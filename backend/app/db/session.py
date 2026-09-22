"""Connexion PostgreSQL par requête (dépendance FastAPI)."""

from collections.abc import Iterator
from contextlib import contextmanager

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


@contextmanager
def connect(database_url: str | None = None) -> Iterator[psycopg.Connection]:
    """
    Connexion hors requête HTTP : tâches de fond, scripts en ligne de commande.

    Même forme que `get_conn` (lignes en dict, validation explicite), mais sans
    dépendance FastAPI : le worker de synchronisation (app/services/riot_queue.py)
    et le script `app.cli.riot_sync` ouvrent la leur.
    """
    with psycopg.connect(
        database_url or settings.database_url,
        row_factory=dict_row,
        connect_timeout=CONNECT_TIMEOUT_SECONDS,
    ) as conn:
        yield conn
