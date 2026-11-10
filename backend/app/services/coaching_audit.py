"""
Journal du coaching (`coaching_audit_log`) : toute action d'administration et tout
remboursement (cahier des charges, section 6).

Contrairement au journal de modération (`audit_logs`, app/services/audit.py, purgé à 12 mois),
ces lignes accompagnent des paiements conservés 10 ans : aucune purge automatique. L'écriture
se fait DANS la transaction de l'action (pas de `commit` ici) : l'action et sa trace sont
validées ou annulées ensemble.
"""

from collections.abc import Mapping
from datetime import date, datetime
from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

SYSTEM_LABEL = "Système"


def _plain(value: Any) -> Any:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Mapping):
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_plain(item) for item in value]
    return value


def record(
    conn: psycopg.Connection,
    actor: Mapping[str, Any] | None,
    action: str,
    entity: str,
    entity_id: str | UUID | None = None,
    *,
    before: Mapping[str, Any] | None = None,
    after: Mapping[str, Any] | None = None,
    actor_label: str | None = None,
) -> None:
    """Ajoute une ligne (sans valider : la transaction de l'appelant s'en charge)."""
    label = actor_label or (actor["display_name"] if actor else SYSTEM_LABEL)
    conn.execute(
        """
        INSERT INTO coaching_audit_log (actor_id, actor_label, action, entity, entity_id,
                                        before, after)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (
            actor["id"] if actor else None,
            label[:64],
            action[:40],
            entity[:30],
            str(entity_id) if entity_id is not None else None,
            Jsonb(_plain(before)) if before is not None else None,
            Jsonb(_plain(after)) if after is not None else None,
        ),
    )


def list_entries(
    conn: psycopg.Connection, *, query: str | None = None, limit: int = 100, offset: int = 0
) -> tuple[list[dict[str, Any]], int]:
    where = "true"
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if query:
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        where = (
            "(actor_label ILIKE %(q)s OR action ILIKE %(q)s OR entity ILIKE %(q)s "
            "OR entity_id ILIKE %(q)s OR before::text ILIKE %(q)s OR after::text ILIKE %(q)s)"
        )
        params["q"] = f"%{escaped}%"
    total = conn.execute(
        f"SELECT count(*) AS n FROM coaching_audit_log WHERE {where}", params
    ).fetchone()
    rows = conn.execute(
        f"""
        SELECT id, actor_id, actor_label, action, entity, entity_id, before, after, at
        FROM coaching_audit_log WHERE {where}
        ORDER BY at DESC, id LIMIT %(limit)s OFFSET %(offset)s
        """,
        params,
    ).fetchall()
    return rows, total["n"] if total else 0
