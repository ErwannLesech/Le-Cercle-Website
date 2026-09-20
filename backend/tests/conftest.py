import os
import uuid
from collections.abc import Iterator

import psycopg
import pytest
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")

requires_postgres = pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)


@pytest.fixture
def isolated_db_url() -> Iterator[str]:
    """
    URL d'une base dont `search_path` pointe sur un schéma jetable (vide),
    supprimé à la fin : la base indiquée par TEST_DATABASE_URL n'est pas polluée.
    """
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL non défini (PostgreSQL requis)")
    schema = f"test_{uuid.uuid4().hex[:10]}"
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            yield make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


@pytest.fixture
def db_conn(isolated_db_url: str) -> Iterator[psycopg.Connection]:
    """Connexion de vérification (lignes en dict) sur le schéma jetable."""
    with psycopg.connect(isolated_db_url, row_factory=dict_row, autocommit=True) as conn:
        yield conn
