"""
Partenaires (table `partners`) : lecture publique et gestion par l'administration.

Ordre d'affichage : niveau de partenariat (du plus au moins visible, cf.
`PARTNER_TIERS`), puis `sort_order`, puis nom.
"""

from typing import Any
from uuid import UUID

import psycopg

from app.models.partner import PARTNER_TIERS, PartnerIn

SELECT_PARTNER = """
    SELECT p.id, p.name, p.tier, p.category, p.category_en, p.description, p.description_en, p.logo_url, p.url,
           p.since_year, p.sort_order, p.is_visible, p.created_at
    FROM partners p
"""
ORDER = (
    "ORDER BY array_position(%(tiers)s::text[], p.tier::text), p.sort_order, lower(p.name), p.id"
)


def list_visible(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(
        f"{SELECT_PARTNER} WHERE p.is_visible {ORDER}", {"tiers": list(PARTNER_TIERS)}
    ).fetchall()


def list_admin(conn: psycopg.Connection) -> list[dict[str, Any]]:
    return conn.execute(f"{SELECT_PARTNER} {ORDER}", {"tiers": list(PARTNER_TIERS)}).fetchall()


def get_admin(conn: psycopg.Connection, partner_id: UUID) -> dict[str, Any] | None:
    return conn.execute(f"{SELECT_PARTNER} WHERE p.id = %s", (partner_id,)).fetchone()


def create(conn: psycopg.Connection, data: PartnerIn) -> dict[str, Any]:
    row = conn.execute(
        """
        INSERT INTO partners (name, tier, category, category_en, description, description_en,
                              logo_url, url, since_year, sort_order, is_visible)
        VALUES (%(name)s, %(tier)s, %(category)s, %(category_en)s, %(description)s,
                %(description_en)s, %(logo_url)s, %(url)s, %(since_year)s, %(sort_order)s,
                %(is_visible)s)
        RETURNING id
        """,
        data.model_dump(),
    ).fetchone()
    conn.commit()
    assert row is not None
    created = get_admin(conn, row["id"])
    assert created is not None
    return created


def update(conn: psycopg.Connection, partner_id: UUID, data: PartnerIn) -> dict[str, Any] | None:
    row = conn.execute(
        """
        UPDATE partners
        SET name = %(name)s, tier = %(tier)s, category = %(category)s,
            category_en = %(category_en)s, description = %(description)s, description_en = %(description_en)s,
            logo_url = %(logo_url)s, url = %(url)s, since_year = %(since_year)s,
            sort_order = %(sort_order)s, is_visible = %(is_visible)s
        WHERE id = %(id)s
        RETURNING id
        """,
        {**data.model_dump(), "id": partner_id},
    ).fetchone()
    conn.commit()
    return get_admin(conn, row["id"]) if row else None


def delete(conn: psycopg.Connection, partner_id: UUID) -> bool:
    deleted = conn.execute(
        "DELETE FROM partners WHERE id = %s RETURNING id", (partner_id,)
    ).fetchone()
    conn.commit()
    return deleted is not None
