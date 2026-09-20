"""Connexion PostgreSQL par requête (dépendance FastAPI)."""

from collections.abc import Iterator

import psycopg
from psycopg.rows import dict_row

from app.core.config import settings

CONNECT_TIMEOUT_SECONDS = 5


def get_conn() -> Iterator[psycopg.Connection]:
    """
    Ouvre une connexion (lignes sous forme de dict) et la ferme à la fin de la requête.

    Les écritures doivent appeler `conn.commit()` elles-mêmes : la validation
    ne dépend pas du moment où FastAPI exécute la fin de cette dépendance.
    """
    with psycopg.connect(
        settings.database_url, row_factory=dict_row, connect_timeout=CONNECT_TIMEOUT_SECONDS
    ) as conn:
        yield conn
