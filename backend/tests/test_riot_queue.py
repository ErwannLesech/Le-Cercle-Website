"""
File d'attente des synchronisations : dédoublonnage, exécution en un seul fil,
suivi de l'avancement. Ni base ni réseau - le rafraîchissement est simulé.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from uuid import uuid4

import pytest

from app.core.config import settings
from app.services import riot_queue, riot_refresh


class FakeConn:
    """Connexion factice : la file ne fait que la passer au rafraîchissement."""


# Capturé avant que la fixture ne le neutralise : seul le test du worker le rétablit.
REAL_START_WORKER = riot_queue.start_worker


@pytest.fixture(autouse=True)
def file_vide(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    @contextmanager
    def fake_connection() -> Iterator[Any]:
        yield FakeConn()

    riot_queue.reset()
    monkeypatch.setattr(riot_queue, "_connection", fake_connection)
    # Par défaut, rien ne s'exécute tout seul : les tests appellent `run_job` quand
    # ils veulent, et vérifient la file sans course avec le thread de traitement.
    monkeypatch.setattr(riot_queue, "start_worker", lambda: None)
    monkeypatch.setattr(riot_queue, "_targets", lambda conn, job: [{"id": uuid4()}])
    yield
    riot_queue.reset()


def fake_refresh(monkeypatch: pytest.MonkeyPatch, statuses: list[str]) -> list[str]:
    """Remplace le rafraîchissement par une suite de résultats programmés."""
    seen: list[str] = []

    def refresh_accounts(conn, accounts, scope, *, force=False, on_result=None):  # type: ignore[no-untyped-def]
        seen.append(f"{len(accounts)} compte(s)")
        results = []
        for status in statuses:
            result = riot_refresh.RefreshResult(uuid4(), "R-One#EUW", status)
            results.append(result)
            if on_result is not None:
                on_result(result)
        return results

    monkeypatch.setattr(riot_refresh, "refresh_accounts", refresh_accounts)
    return seen


# --- Dépôt ------------------------------------------------------------------


def test_deux_demandes_identiques_n_en_font_qu_une() -> None:
    first = riot_queue.submit("ranks", label="bouton du site")
    second = riot_queue.submit("ranks", label="tâche périodique")
    assert second is first  # la seconde rejoint la première, la file n'enfle pas


def test_deux_comptes_differents_font_deux_demandes() -> None:
    first = riot_queue.submit("ranks", account_ids=[uuid4()])
    second = riot_queue.submit("ranks", account_ids=[uuid4()])
    assert first is not second


def test_perimetre_inconnu_refuse() -> None:
    with pytest.raises(KeyError):
        riot_queue.submit("n-importe-quoi")


def test_file_saturee(monkeypatch: pytest.MonkeyPatch) -> None:
    """Passé le plafond, une nouvelle demande est refusée plutôt que mise de côté."""
    monkeypatch.setattr(riot_queue, "MAX_QUEUED", 1)
    riot_queue.submit("ranks", account_ids=[uuid4()])
    with pytest.raises(riot_queue.QueueFull):
        riot_queue.submit("ladder", account_ids=[uuid4()])


# --- Exécution --------------------------------------------------------------


def test_avancement_compte_les_resultats(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_refresh(monkeypatch, ["ok", "error", "skipped", "ok"])
    job = riot_queue.run_job(riot_queue.Job("j1", "ranks", None, False, "test"))

    assert job.state == "done"
    assert (job.done, job.errors, job.skipped) == (4, 1, 1)
    assert job.started_at is not None and job.finished_at is not None


def test_une_panne_ne_tue_pas_la_file(monkeypatch: pytest.MonkeyPatch) -> None:
    def explose(*_: Any, **__: Any) -> None:
        raise RuntimeError("base injoignable")

    monkeypatch.setattr(riot_refresh, "refresh_accounts", explose)
    job = riot_queue.run_job(riot_queue.Job("j2", "ranks", None, False, "test"))

    assert job.state == "failed" and job.message is not None
    assert "injoignable" in job.message
    # La file reste utilisable pour la demande suivante.
    assert riot_queue.submit("ladder").state == "queued"


def test_le_worker_traite_les_demandes_deposees(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(riot_queue, "start_worker", REAL_START_WORKER)
    fake_refresh(monkeypatch, ["ok"])
    job = riot_queue.submit("ranks", label="test")
    riot_queue.drain()
    assert job.state == "done" and job.done == 1


# --- Suivi ------------------------------------------------------------------


def test_etat_de_la_file(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_sync_enabled", False)
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    monkeypatch.setattr(riot_queue, "start_worker", REAL_START_WORKER)
    fake_refresh(monkeypatch, ["ok"])
    job = riot_queue.submit("ranks", label="test")
    riot_queue.drain()

    status = riot_queue.status()
    assert status["configured"] is True and status["periodic_enabled"] is False
    assert status["jobs"][0]["id"] == job.id
    assert status["rate_limiter"]["app"]["windows"]


def test_l_historique_des_demandes_est_borne(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(riot_queue, "start_worker", REAL_START_WORKER)
    fake_refresh(monkeypatch, ["ok"])
    for _ in range(riot_queue.JOB_HISTORY + 5):
        riot_queue.submit("ranks", account_ids=[uuid4()])
    riot_queue.drain()
    assert len(riot_queue.status()["jobs"]) <= riot_queue.JOB_HISTORY


def test_la_tache_periodique_depose_le_perimetre_configure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "riot_sync_scope", "profile")
    fake_refresh(monkeypatch, ["ok"])
    jobs = riot_queue.periodic_jobs()
    job = next(jobs)
    assert job.scope == "profile" and job.account_ids is None
    assert "périodique" in job.label
