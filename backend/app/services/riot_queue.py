"""
File d'attente des synchronisations Riot : un seul fil d'exécution, tout le temps.

Pourquoi une file plutôt qu'un appel direct ? Parce qu'un rafraîchissement peut
durer plusieurs minutes (le limiteur fait attendre), alors qu'une requête HTTP
doit répondre tout de suite. Le bouton « Actualiser » du site, la tâche
périodique et l'administration déposent donc une demande ici et repartent ; un
unique thread les traite l'une après l'autre.

Conséquence voulue : deux appels Riot ne partent jamais en parallèle, quelle que
soit leur origine (CLAUDE.md, contrainte n°1). Le verrou de `riot_refresh.py`
est une seconde barrière, pour le cas où quelqu'un appellerait le service
directement.

Deux demandes identiques encore en attente n'en font qu'une : cinquante
visiteurs qui cliquent sur « Actualiser » pour le même compte, c'est une seule
synchronisation.

Tout est en mémoire : au redémarrage, la file est vide et les demandes en cours
sont perdues. C'est assumé - la tâche périodique repassera, et l'état durable
est en base.
"""

import logging
import queue
import threading
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import psycopg

from app.core.config import settings
from app.core.rate_limiter import get_limiter
from app.db import session
from app.services import riot_accounts, riot_api, riot_refresh

logger = logging.getLogger("uvicorn.error")

# Demandes gardées en mémoire pour l'affichage de l'avancement (les plus anciennes
# sont oubliées) et plafond de la file, au-delà duquel une demande est refusée.
JOB_HISTORY = 20
MAX_QUEUED = 100
# Délai d'arrêt du worker : au-delà, on laisse le thread (démon) mourir avec le processus.
STOP_TIMEOUT_SECONDS = 5.0


@dataclass
class Job:
    """Une demande de synchronisation, de son dépôt à sa fin."""

    id: str
    # Périmètre demandé (cf. riot_refresh.SCOPES).
    scope: str
    # Comptes visés ; None = tous les comptes visibles.
    account_ids: list[UUID] | None
    force: bool
    # Origine, pour les journaux et l'administration (« bouton du site »…).
    label: str
    state: str = "queued"  # queued | running | done | failed
    queued_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    started_at: datetime | None = None
    finished_at: datetime | None = None
    total: int = 0
    done: int = 0
    errors: int = 0
    skipped: int = 0
    message: str | None = None

    def key(self) -> str:
        """Deux demandes de même clé sont la même demande (dédoublonnage)."""
        targets = ",".join(sorted(str(i) for i in self.account_ids)) if self.account_ids else "all"
        return f"{self.scope}:{targets}:{self.force}"

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "scope": self.scope,
            "label": self.label,
            "state": self.state,
            "total": self.total,
            "done": self.done,
            "errors": self.errors,
            "skipped": self.skipped,
            "queued_at": self.queued_at,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "message": self.message,
        }


class QueueFull(Exception):
    """La file est saturée : la demande n'est pas acceptée."""


_lock = threading.Lock()
_pending: queue.Queue[Job | None] = queue.Queue()
_jobs: dict[str, Job] = {}
_order: list[str] = []
_worker: threading.Thread | None = None
# Remplaçable dans les tests, pour travailler sur un schéma jetable.
_connection: Callable[[], AbstractContextManager[psycopg.Connection]] = session.connect


def set_connection_factory(
    factory: Callable[[], AbstractContextManager[psycopg.Connection]],
) -> None:
    """Change la façon d'ouvrir la connexion du worker (tests)."""
    global _connection
    _connection = factory


# --- Dépôt d'une demande ----------------------------------------------------


def submit(
    scope: str,
    *,
    account_ids: list[UUID] | None = None,
    force: bool = False,
    label: str = "",
) -> Job:
    """
    Dépose une demande et rend la main tout de suite.

    Si la même demande attend déjà, c'est elle qui est renvoyée : rien n'est
    ajouté à la file.
    """
    riot_refresh.scope_of(scope)  # lève KeyError si le périmètre n'existe pas
    job = Job(uuid4().hex[:8], scope, account_ids, force, label)
    with _lock:
        existing = next(
            (
                other
                for other in _jobs.values()
                if other.state == "queued" and other.key() == job.key()
            ),
            None,
        )
        if existing is not None:
            return existing
        if _pending.qsize() >= MAX_QUEUED:
            raise QueueFull
        _remember(job)
    _pending.put(job)
    start_worker()
    return job


def _remember(job: Job) -> None:
    _jobs[job.id] = job
    _order.append(job.id)
    _forget_old_jobs()


def _forget_old_jobs() -> None:
    """
    Purge les demandes TERMINÉES les plus anciennes au-delà de `JOB_HISTORY`.

    Appelée à chaque dépôt et à chaque fin d'exécution (`run_job`) : un dépôt
    seul ne suffit pas - lors d'une rafale de demandes traitées une par une,
    les plus anciennes sont encore en cours à CE moment-là, la purge s'arrête
    donc avant d'atteindre le plafond, et rien ne la reprend une fois ces
    demandes terminées si on ne rappelle pas cette fonction après coup.
    """
    while len(_order) > JOB_HISTORY:
        if _jobs[_order[0]].state not in ("done", "failed"):
            break  # une demande encore en cours n'est jamais oubliée
        del _jobs[_order.pop(0)]


def get_job(job_id: str) -> Job | None:
    with _lock:
        return _jobs.get(job_id)


def status() -> dict[str, Any]:
    """État de la file, du limiteur et de la configuration - pour le site et l'administration."""
    with _lock:
        jobs = [_jobs[job_id].public() for job_id in reversed(_order) if job_id in _jobs]
        running = next((job for job in jobs if job["state"] == "running"), None)
    return {
        "configured": riot_api.is_configured(),
        "periodic_enabled": settings.riot_sync_enabled,
        "interval_seconds": settings.riot_sync_interval_seconds,
        "queued": _pending.qsize(),
        "running": running,
        "jobs": jobs,
        "rate_limiter": get_limiter().snapshot(),
    }


# --- Exécution --------------------------------------------------------------


def _targets(conn: psycopg.Connection, job: Job) -> list[dict[str, Any]]:
    if job.account_ids is None:
        return riot_accounts.list_ladder(conn, visible_only=True)
    found = [riot_accounts.get(conn, account_id) for account_id in job.account_ids]
    return [account for account in found if account is not None]


def run_job(job: Job) -> Job:
    """Exécute une demande (appelée par le worker ; directement dans les tests)."""
    job.state = "running"
    job.started_at = datetime.now(UTC)
    try:
        with _connection() as conn:
            accounts = _targets(conn, job)
            job.total = len(accounts)

            def progress(result: riot_refresh.RefreshResult) -> None:
                job.done += 1
                if result.status == "error":
                    job.errors += 1
                elif result.status == "skipped":
                    job.skipped += 1

            riot_refresh.refresh_accounts(
                conn,
                accounts,
                riot_refresh.scope_of(job.scope),
                force=job.force,
                on_result=progress,
            )
        job.state = "done"
    except Exception as error:  # base injoignable, clé refusée, bug : la file survit
        job.state = "failed"
        job.message = str(error)
        logger.exception("Synchronisation Riot %s en échec", job.id)
    finally:
        job.finished_at = datetime.now(UTC)
        with _lock:  # rejoue la purge : elle a pu être bloquée au dépôt (cf. _forget_old_jobs)
            _forget_old_jobs()
    logger.info(
        "Synchronisation Riot %s (%s) : %s - %d compte(s), %d erreur(s), %d ignoré(s)",
        job.id,
        job.label or job.scope,
        job.state,
        job.done,
        job.errors,
        job.skipped,
    )
    return job


def _work() -> None:
    while True:
        job = _pending.get()
        try:
            if job is None:  # demande d'arrêt
                return
            run_job(job)
        finally:
            _pending.task_done()


def start_worker() -> None:
    """Démarre le thread de traitement s'il ne tourne pas déjà (idempotent)."""
    global _worker
    with _lock:
        if _worker is not None and _worker.is_alive():
            return
        _worker = threading.Thread(target=_work, name="riot-sync", daemon=True)
        _worker.start()


def stop_worker() -> None:
    """Demande l'arrêt du worker. La demande en cours, elle, va jusqu'au bout."""
    global _worker
    with _lock:
        worker, _worker = _worker, None
    if worker is not None and worker.is_alive():
        _pending.put(None)
        worker.join(timeout=STOP_TIMEOUT_SECONDS)


def drain() -> None:
    """Attend que toutes les demandes déposées soient traitées (tests)."""
    _pending.join()


def reset() -> None:
    """Vide file et historique (tests uniquement)."""
    stop_worker()
    with _lock:
        _jobs.clear()
        _order.clear()
    while not _pending.empty():
        _pending.get_nowait()
        _pending.task_done()


# --- Tâche périodique -------------------------------------------------------


def periodic_jobs() -> Iterator[Job]:
    """
    Dépose une synchronisation complète, puis attend l'intervalle configuré.

    Générateur plutôt que boucle : `app/main.py` l'entoure d'un `asyncio.sleep`,
    ce qui garde ce module libre de toute dépendance à la boucle d'événements et
    rend la logique testable sans attendre plusieurs minutes.
    """
    while True:
        yield submit(
            settings.riot_sync_scope,
            label=f"tâche périodique ({settings.riot_sync_interval_seconds} s)",
        )


def periodic_live_jobs() -> Iterator[Job]:
    """
    Comme `periodic_jobs()`, pour le suivi « en direct » du roster (scope `live`).

    Passe par la même file et le même limiteur que `periodic_jobs()` : les deux
    tâches périodiques ne doublent jamais le débit réel vers Riot, seulement le
    temps d'attente de l'une devant l'autre (cf. CLAUDE.md, contrainte n°1).
    """
    while True:
        yield submit(
            "live",
            label=f"suivi en direct ({settings.riot_live_sync_interval_seconds} s)",
        )
