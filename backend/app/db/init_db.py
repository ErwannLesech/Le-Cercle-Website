"""
Initialisation de la base de données : crée les tables et les colonnes
manquantes, à chaque démarrage du backend.

- Idempotent : sans rien à faire, il n'exécute aucune modification.
- Tout se passe dans UNE transaction : en cas d'erreur, rien n'est appliqué.
- Un verrou consultatif évite que deux processus (rechargement à chaud,
  plusieurs conteneurs) modifient le schéma en même temps.
- PostgreSQL peut ne pas être prêt quand le backend démarre (docker compose
  ne l'attend pas) : la connexion est retentée quelques secondes.

Lancement manuel (depuis le conteneur backend) :
    python -m app.db.init_db

Désactivation au démarrage : variable d'environnement DB_AUTO_INIT=false.
"""

import logging
import time
from collections.abc import Mapping

import psycopg

from app.core.config import settings
from app.db.schema import (
    TABLES,
    backfill_statements,
    build_statements,
    check_statements,
    obsolete_columns,
    position_statements,
)

# Logger d'uvicorn : ses messages apparaissent dans la sortie de `uvicorn`.
logger = logging.getLogger("uvicorn.error")

CONNECT_ATTEMPTS = 20
CONNECT_DELAY_SECONDS = 1.5
# Sans délai maximum, une machine qui ne répond pas peut bloquer plusieurs
# dizaines de secondes par tentative.
CONNECT_TIMEOUT_SECONDS = 5
# Identifiant arbitraire du verrou consultatif (le même pour tous les processus).
SCHEMA_LOCK_ID = 727_401


def _connect(url: str) -> psycopg.Connection:
    """Ouvre la connexion, en réessayant tant que PostgreSQL démarre."""
    last_error: Exception | None = None
    for attempt in range(1, CONNECT_ATTEMPTS + 1):
        try:
            return psycopg.connect(url, connect_timeout=CONNECT_TIMEOUT_SECONDS)
        except psycopg.OperationalError as error:
            last_error = error
            logger.warning(
                "Base de données injoignable (tentative %d/%d) : %s",
                attempt,
                CONNECT_ATTEMPTS,
                str(error).strip(),
            )
            time.sleep(CONNECT_DELAY_SECONDS)
    raise RuntimeError("Base de données injoignable : initialisation abandonnée") from last_error


def _existing_columns(conn: psycopg.Connection) -> dict[str, set[str]]:
    """Colonnes présentes, par table, pour les tables du schéma uniquement."""
    rows = conn.execute(
        """
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ANY(%s)
        """,
        (list(TABLES),),
    ).fetchall()
    columns: dict[str, set[str]] = {}
    for table, column in rows:
        columns.setdefault(table, set()).add(column)
    return columns


def _check_constraint(conn: psycopg.Connection, table: str, column: str) -> tuple[str, str] | None:
    """Contrainte CHECK (nom, définition) actuelle d'une colonne, si présente."""
    row = conn.execute(
        """
        SELECT c.conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        WHERE c.conrelid = to_regclass(%s) AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) LIKE %s
        """,
        (table, f"%{column}%"),
    ).fetchone()
    return (row[0], row[1]) if row else None


def _position_column(conn: psycopg.Connection) -> tuple[tuple[str, str] | None, int | None]:
    """Contrainte CHECK (nom, définition) et longueur actuelles de `players.position`, si présentes."""
    length = conn.execute(
        """
        SELECT character_maximum_length FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'players'
          AND column_name = 'position'
        """
    ).fetchone()
    constraint = _check_constraint(conn, "players", "position")
    return (constraint, length[0] if length else None)


def _log_changes(before: Mapping[str, set[str]], after: Mapping[str, set[str]]) -> None:
    changes = 0
    for table in TABLES:
        if table not in before:
            logger.info("Base de données : table créée : %s", table)
            changes += 1
            continue
        for column in sorted(after.get(table, set()) - before[table]):
            logger.info("Base de données : colonne ajoutée : %s.%s", table, column)
            changes += 1
    if changes == 0:
        logger.info("Base de données : schéma déjà à jour")
    for table, columns in obsolete_columns(after).items():
        logger.warning(
            "Base de données : %s.%s absente du schéma actuel (ancien schéma ?), conservée "
            "telle quelle. Si elle bloque des insertions, réinitialiser la base (voir README).",
            table,
            ", ".join(columns),
        )


def init_db(database_url: str | None = None) -> None:
    """Complète le schéma (tables et colonnes manquantes). Voir l'en-tête du module."""
    url = database_url or settings.database_url
    with _connect(url) as conn:  # valide la transaction à la sortie, l'annule si erreur
        conn.execute("SELECT pg_advisory_xact_lock(%s)", (SCHEMA_LOCK_ID,))
        before = _existing_columns(conn)
        for statement in build_statements(before):
            conn.execute(statement)
        for statement in backfill_statements(before):
            conn.execute(statement)
        for statement in position_statements(*_position_column(conn)):
            conn.execute(statement)
        # Formats de phase : la liste suit le schéma (format libre ajouté après coup).
        for statement in check_statements(
            "event_stages", "format", _check_constraint(conn, "event_stages", "format")
        ):
            conn.execute(statement)
        after = _existing_columns(conn)
    _log_changes(before, after)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    init_db()
