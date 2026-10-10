"""
Journal d'audit (table `audit_logs`) : qui a changé quoi, et le texte avant/après.

Décision développeur du 2026-09-30, à valider avec le client. Sert à la modération
(un texte vulgaire saisi sur son propre récit, un droit accordé à tort…) ; lisible par
les administrateurs seulement (`GET /api/admin/audit`, app/api/audit.py).

RGPD :
- finalité unique, la sécurité et la modération du site ; ni mot de passe, ni jeton, ni
  adresse IP ne sont enregistrés (seulement les champs éditoriaux que l'on modère) ;
- écriture seule : aucune route ne modifie ni ne supprime une ligne ;
- purge automatique passé `AUDIT_RETENTION_DAYS` (`purge_expired`, déclenchée au fil des
  écritures, sans nouvelle tâche de fond) ;
- à la suppression d'un compte, `anonymize_actor` efface le pseudo de l'acteur : la trace de
  ce qui a changé sur le site reste, sans lien avec la personne.

Une écriture du journal ne fait JAMAIS échouer l'action qu'elle décrit : `record` est appelée
APRÈS la validation de la modification (les services valident eux-mêmes leur transaction) et
un échec est seulement signalé dans les logs du serveur.
"""

import logging
import time
from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from app.core.config import settings
from app.core.permissions import ROLES

logger = logging.getLogger("uvicorn.error")

# Un texte reste lisible en entier pour la modération ; au-delà, on tronque (garde-fou de taille).
MAX_TEXT_LENGTH = 5_000
PURGE_EVERY_SECONDS = 3_600
ANONYMIZED_LABEL = "Compte supprimé"

_last_purge = 0.0


def _plain(value: Any) -> Any:
    """Valeur JSON : identifiants et dates en texte, textes très longs tronqués."""
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, str):
        return value if len(value) <= MAX_TEXT_LENGTH else value[:MAX_TEXT_LENGTH] + "…"
    if isinstance(value, Mapping):
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_plain(item) for item in value]
    return value


def _is_empty(value: Any) -> bool:
    return value is None or value == "" or value == [] or value == {}


def diff(
    before: Mapping[str, Any] | None, after: Mapping[str, Any] | None, fields: Iterable[str]
) -> dict[str, dict[str, Any]]:
    """
    Champs qui ont changé, `{"champ": {"avant": …, "apres": …}}`. Sans `before` (création) ou
    sans `after` (suppression), chaque champ renseigné est listé, l'autre côté vaut None.
    Passer d'« absent » à « vide » n'est pas un changement.
    """
    changes: dict[str, dict[str, Any]] = {}
    for field in fields:
        old = _plain(before.get(field)) if before is not None else None
        new = _plain(after.get(field)) if after is not None else None
        if old != new and not (_is_empty(old) and _is_empty(new)):
            changes[field] = {"avant": old, "apres": new}
    return changes


def actor_role(user: Mapping[str, Any]) -> str:
    """Rôle du compte au moment de l'action : admin, sinon ses rôles d'administration, sinon joueur."""
    if user.get("is_admin"):
        return "admin"
    roles = [role for role in user.get("admin_roles") or () if role in ROLES]
    return ",".join(roles)[:30] or "player"


def record(
    conn: psycopg.Connection,
    actor: Mapping[str, Any] | None,
    action: str,
    entity_type: str,
    *,
    entity_id: str | UUID | None = None,
    entity_label: str | None = None,
    changes: Mapping[str, Any] | None = None,
    role: str | None = None,
    actor_label: str | None = None,
) -> None:
    """
    Ajoute une ligne au journal et valide. Une modification sans aucun changement réel
    (`update` avec `changes` vide) n'est pas journalisée. `actor` est le compte connecté ;
    sans compte (bot Discord), `actor_label` et `role` décrivent l'acteur.
    """
    if action == "update" and not changes:
        return
    label = actor_label or (actor["display_name"] if actor else "Inconnu")
    try:
        conn.execute(
            """
            INSERT INTO audit_logs (actor_user_id, actor_label, actor_role, action, entity_type,
                                    entity_id, entity_label, changes)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                actor["id"] if actor else None,
                label[:64],
                role or (actor_role(actor) if actor else "bot"),
                action,
                entity_type,
                str(entity_id) if entity_id is not None else None,
                entity_label[:200] if entity_label else None,
                Jsonb(_plain(changes or {})),
            ),
        )
        conn.commit()
    except psycopg.Error:
        conn.rollback()
        logger.exception("Journal d'audit : écriture impossible (%s %s)", action, entity_type)
        return
    _purge_if_due(conn)


def purge_expired(conn: psycopg.Connection) -> int:
    """Supprime les lignes plus vieilles que `AUDIT_RETENTION_DAYS` (RGPD)."""
    deleted = conn.execute(
        "DELETE FROM audit_logs WHERE created_at < now() - make_interval(days => %s) RETURNING id",
        (settings.audit_retention_days,),
    ).fetchall()
    conn.commit()
    return len(deleted)


def _purge_if_due(conn: psycopg.Connection) -> None:
    """Au plus une purge par heure et par processus, au fil des écritures (pas de tâche de fond)."""
    global _last_purge
    now = time.monotonic()
    if _last_purge and now - _last_purge < PURGE_EVERY_SECONDS:
        return
    _last_purge = now
    try:
        purge_expired(conn)
    except psycopg.Error:
        conn.rollback()
        logger.exception("Journal d'audit : purge impossible")


def anonymize_actor(conn: psycopg.Connection, user_id: UUID | str) -> int:
    """
    Efface le pseudo de l'acteur sur toutes ses lignes (à appeler avant de supprimer son
    compte, droit à l'effacement). Les lignes restent : ce qui a changé sur le site n'est pas
    une donnée de la personne.
    """
    updated = conn.execute(
        "UPDATE audit_logs SET actor_label = %s, actor_user_id = NULL "
        "WHERE actor_user_id = %s RETURNING id",
        (ANONYMIZED_LABEL, user_id),
    ).fetchall()
    conn.commit()
    return len(updated)


def _like(text: str) -> str:
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def list_actors(conn: psycopg.Connection) -> list[dict[str, Any]]:
    """Les personnes présentes dans le journal (pseudo copié à l'action) et leur nombre d'actions."""
    return conn.execute(
        "SELECT actor_label, count(*) AS n FROM audit_logs "
        "GROUP BY actor_label ORDER BY lower(actor_label), actor_label"
    ).fetchall()


def lines_delta(
    before: Iterable[str] | None, after: Iterable[str] | None, *, limit: int = 40
) -> dict[str, list[str]] | None:
    """
    Pour une longue liste de lignes (les matchs d'un événement), seulement ce qui a changé :
    `{"avant": lignes disparues, "apres": lignes nouvelles}`, ou None si rien n'a bougé.
    Au-delà de `limit` lignes d'un côté, la fin est résumée (le journal reste lisible).
    """
    old, new = list(before or ()), list(after or ())
    removed = [line for line in old if line not in new]
    added = [line for line in new if line not in old]
    if not removed and not added:
        return None

    def cap(lines: list[str]) -> list[str]:
        if len(lines) <= limit:
            return lines
        return [*lines[:limit], f"… et {len(lines) - limit} autres"]

    return {"avant": cap(removed), "apres": cap(added)}


def list_logs(
    conn: psycopg.Connection,
    *,
    query: str | None = None,
    entity_types: Iterable[str] | None = None,
    action: str | None = None,
    actor: str | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    """
    Lignes du journal, la plus récente d'abord, et leur nombre total (pagination).
    `query` cherche dans l'acteur, l'élément touché ET le texte des changements : c'est ce qui
    permet de retrouver un mot précis (modération). `entity_types` garde les lignes de l'un de
    ces types (ex. toutes les rubriques de contenu) ; `actor` est le pseudo exact d'une personne.
    """
    where = ["true"]
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if query:
        where.append(
            "(actor_label ILIKE %(q)s OR entity_label ILIKE %(q)s OR changes::text ILIKE %(q)s)"
        )
        params["q"] = _like(query)
    types = list(entity_types or ())
    if types:
        where.append("entity_type = ANY(%(entity_types)s)")
        params["entity_types"] = types
    if actor:
        where.append("actor_label = %(actor)s")
        params["actor"] = actor
    if action:
        where.append("action = %(action)s")
        params["action"] = action
    if since:
        where.append("created_at >= %(since)s")
        params["since"] = since
    if until:
        where.append("created_at < %(until)s")
        params["until"] = until
    clause = " AND ".join(where)
    total = conn.execute(f"SELECT count(*) AS n FROM audit_logs WHERE {clause}", params).fetchone()
    rows = conn.execute(
        f"""
        SELECT id, created_at, actor_user_id, actor_label, actor_role, action, entity_type,
               entity_id, entity_label, changes
        FROM audit_logs WHERE {clause}
        ORDER BY created_at DESC, id LIMIT %(limit)s OFFSET %(offset)s
        """,
        params,
    ).fetchall()
    assert total is not None
    return rows, total["n"]


def milestone_lines(milestones: Iterable[Mapping[str, Any]]) -> list[str]:
    """Une ligne lisible par jalon de chronologie (« 2026-05-01 - Titre (place 2) »), pour le journal."""
    lines = []
    for item in milestones:
        place = f" (place {item['place']})" if item.get("place") else ""
        lines.append(f"{_plain(item['happened_on'])} - {item['title']}{place}")
    return sorted(lines)
