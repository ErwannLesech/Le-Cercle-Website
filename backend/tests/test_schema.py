import os
import re
import uuid

import psycopg
import pytest
from psycopg.conninfo import make_conninfo

from app.db.init_db import init_db
from app.db.schema import (
    INDEXES,
    TABLES,
    backfill_statements,
    build_statements,
    is_valid_identifier,
    obsolete_columns,
    check_statements,
    position_statements,
)

# --- Tests purs (aucune base requise) ---------------------------------------


def test_noms_de_tables_et_colonnes_en_snake_case_minuscule() -> None:
    for table, columns in TABLES.items():
        assert is_valid_identifier(table), table
        for column, _ in columns:
            assert is_valid_identifier(column), f"{table}.{column}"


def test_pas_de_colonne_en_double_ni_de_colonne_id() -> None:
    for table, columns in TABLES.items():
        names = [column for column, _ in columns]
        assert len(names) == len(set(names)), table
        assert "id" not in names, f"{table} : `id` est déjà la clé primaire"


def test_une_table_reference_seulement_des_tables_definies_avant_elle() -> None:
    defined: set[str] = set()
    for table, columns in TABLES.items():
        for _, definition in columns:
            for target in re.findall(r"REFERENCES\s+(\w+)", definition):
                assert target in defined, f"{table} référence {target} avant sa création"
        defined.add(table)


def test_les_comptes_riot_ne_dependent_pas_des_comptes_du_site() -> None:
    # Un compte Riot peut être ajouté par le bot, le site ou directement en
    # base, sans compte du site : aucune clé étrangère vers `users`, et pas de
    # propriétaire obligatoire.
    definitions = dict(TABLES["riot_accounts"])
    assert not any("REFERENCES users" in definition for definition in definitions.values())
    assert "user_id" not in definitions
    assert "NOT NULL" not in definitions["discord_id"]
    assert "UNIQUE" not in definitions["discord_id"]  # plusieurs comptes par personne
    # Le rattachement à un joueur de la structure, lui, est facultatif et se
    # dénoue tout seul si la fiche joueur disparaît (le compte reste au classement).
    assert "NOT NULL" not in definitions["player_id"]
    assert "REFERENCES players(id) ON DELETE SET NULL" in definitions["player_id"]


def test_un_post_a_un_format_une_video_et_un_auteur_supprimable() -> None:
    posts = dict(TABLES["posts"])
    assert "'article'" in posts["format"] and "'video'" in posts["format"]
    assert "NOT NULL DEFAULT 'article'" in posts["format"]  # remplit les posts déjà en base
    assert "video_url" in posts
    # Le compte auteur peut être supprimé (RGPD) sans supprimer ses publications.
    assert posts["author_id"] == "uuid REFERENCES users(id) ON DELETE SET NULL"


def test_table_posts_ancienne_recoit_les_nouvelles_colonnes() -> None:
    existing = {table: {"id", *(c for c, _ in columns)} for table, columns in TABLES.items()}
    existing["posts"] -= {"format", "video_url", "author_id"}
    statements = build_statements(existing)[: -len(INDEXES)]
    assert [s.split(" ADD COLUMN IF NOT EXISTS ")[1].split()[0] for s in statements] == [
        "format",
        "video_url",
        "author_id",
    ]


def test_anciennes_colonnes_signalees_sans_etre_supprimees() -> None:
    existing = {table: {"id", *(c for c, _ in columns)} for table, columns in TABLES.items()}
    assert obsolete_columns(existing) == {}
    existing["riot_accounts"].add("user_id")
    assert obsolete_columns(existing) == {"riot_accounts": ["user_id"]}
    # Aucune instruction ne touche à la colonne obsolète (les index de `post_ratings`, eux,
    # portent légitimement une colonne `user_id`).
    assert not any(
        "user_id" in s for s in build_statements(existing) if s.startswith("ALTER TABLE")
    )


def test_base_vierge_cree_toutes_les_tables() -> None:
    statements = build_statements()
    creations = [s for s in statements if s.startswith("CREATE TABLE IF NOT EXISTS")]
    assert len(creations) == len(TABLES)
    assert not any(s.startswith("ALTER TABLE") for s in statements)
    for table, columns in TABLES.items():
        creation = next(s for s in creations if f"EXISTS {table} (" in s)
        for column, _ in columns:
            assert f"\n    {column} " in creation, f"{table}.{column}"


def test_table_existante_recoit_seulement_les_colonnes_manquantes() -> None:
    existing = {table: {"id", *(c for c, _ in columns)} for table, columns in TABLES.items()}
    existing["partners"].discard("description")
    statements = build_statements(existing)
    assert statements[: -len(INDEXES)] == [
        "ALTER TABLE partners ADD COLUMN IF NOT EXISTS description varchar(500)"
    ]


def test_schema_a_jour_ne_produit_que_des_index_idempotents() -> None:
    existing = {table: {"id", *(c for c, _ in columns)} for table, columns in TABLES.items()}
    assert build_statements(existing) == list(INDEXES)


def test_toutes_les_instructions_sont_idempotentes() -> None:
    for statement in build_statements():
        assert "IF NOT EXISTS" in statement, statement


# --- Test d'intégration (PostgreSQL requis) ---------------------------------
# Lancer avec, par exemple :
#   TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/db pytest
# Le test travaille dans un schéma jetable, supprimé à la fin : la base
# indiquée n'est pas polluée.

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")


def _columns(conn: psycopg.Connection, schema: str) -> dict[str, set[str]]:
    rows = conn.execute(
        "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = %s",
        (schema,),
    ).fetchall()
    columns: dict[str, set[str]] = {}
    for table, column in rows:
        columns.setdefault(table, set()).add(column)
    return columns


@pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)
def test_init_db_est_idempotent_et_recree_une_colonne_manquante() -> None:
    assert TEST_DATABASE_URL is not None
    schema = f"test_{uuid.uuid4().hex[:10]}"
    url = make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            init_db(url)
            init_db(url)  # deuxième démarrage : rien à faire, aucune erreur
            expected = {table: {"id", *(c for c, _ in cols)} for table, cols in TABLES.items()}
            assert _columns(admin, schema) == expected

            # Une colonne disparue est recréée au démarrage suivant.
            admin.execute(f"ALTER TABLE {schema}.partners DROP COLUMN description")
            init_db(url)
            assert "description" in _columns(admin, schema)["partners"]
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


@pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)
def test_table_posts_existante_et_remplie_est_completee_sans_perte() -> None:
    assert TEST_DATABASE_URL is not None
    schema = f"test_{uuid.uuid4().hex[:10]}"
    url = make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            # Table `posts` telle qu'elle existait avant le type de post et l'auteur.
            admin.execute(
                f"""
                CREATE TABLE {schema}.posts (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    kind varchar(10) NOT NULL, slug varchar(160) NOT NULL UNIQUE,
                    title varchar(200) NOT NULL, body text NOT NULL
                )
                """
            )
            admin.execute(
                f"INSERT INTO {schema}.posts (kind, slug, title, body) VALUES ('news', 's', 't', 'b')"
            )
            init_db(url)
            row = admin.execute(
                f"SELECT format, video_url, author_id, title FROM {schema}.posts"
            ).fetchone()
            assert row == ("article", None, None, "t")
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


def test_equipes_d_un_joueur_recopiees_une_seule_fois() -> None:
    avant = {"players": {"id", "team_id", "handle"}, "teams": {"id"}}
    [copie] = backfill_statements(avant)
    assert "INSERT INTO player_teams" in copie and "FROM players WHERE team_id IS NOT NULL" in copie
    # Table déjà créée (démarrage suivant) ou base vierge : rien à recopier.
    assert backfill_statements({**avant, "player_teams": {"id"}}) == []
    assert backfill_statements({}) == []
    assert backfill_statements({"players": {"id", "handle"}}) == []


def test_ancienne_colonne_team_id_n_est_plus_signalee() -> None:
    assert "team_id" not in dict(TABLES["players"])
    existing = {"players": {"id", "team_id", *(c for c, _ in TABLES["players"])}}
    assert obsolete_columns(existing) == {}


@pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)
def test_base_a_une_equipe_par_joueur_migree_vers_plusieurs_equipes() -> None:
    assert TEST_DATABASE_URL is not None
    schema = f"test_{uuid.uuid4().hex[:10]}"
    url = make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            # Schéma d'avant `player_teams` : une équipe au plus par joueur.
            admin.execute(
                f"""
                CREATE TABLE {schema}.teams (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    slug varchar(80) NOT NULL UNIQUE, name varchar(80) NOT NULL
                )
                """
            )
            admin.execute(
                f"""
                CREATE TABLE {schema}.players (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    team_id uuid REFERENCES {schema}.teams(id) ON DELETE SET NULL,
                    handle varchar(60) NOT NULL
                )
                """
            )
            admin.execute(f"INSERT INTO {schema}.teams (slug, name) VALUES ('alpha', 'Alpha')")
            admin.execute(
                f"""
                INSERT INTO {schema}.players (team_id, handle)
                SELECT id, 'Membre' FROM {schema}.teams
                UNION ALL SELECT NULL, 'Staff'
                """
            )
            init_db(url)
            rows = admin.execute(
                f"""
                SELECT p.handle FROM {schema}.player_teams pt
                JOIN {schema}.players p ON p.id = pt.player_id
                """
            ).fetchall()
            assert rows == [("Membre",)]

            # Retirer l'équipe puis redémarrer ne la ressuscite pas depuis l'ancienne colonne.
            admin.execute(f"DELETE FROM {schema}.player_teams")
            init_db(url)
            assert admin.execute(f"SELECT count(*) FROM {schema}.player_teams").fetchone() == (0,)
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


def test_contrainte_des_postes_remplacee_seulement_s_il_manque_un_poste() -> None:
    ancienne = (
        "players_position_check",
        (
            "CHECK ((\"position\")::text = ANY (ARRAY['top'::text, 'jungle'::text, 'mid'::text, "
            "'adc'::text, 'support'::text, 'fill'::text, 'coach'::text, 'manager'::text, "
            "'analyst'::text, 'other'::text]))"
        ),
    )
    widen, drop, add = position_statements(ancienne, 12)
    assert "varchar(20)" in widen
    assert "DROP CONSTRAINT" in drop and "players_position_check" in drop
    assert "'stylist'" in add and "'community_manager'" in add
    # À jour (ou absente) : rien à faire, donc aucun verrou à chaque démarrage.
    assert position_statements((ancienne[0], add), 20) == []
    assert position_statements(None, None) == []


@pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL non défini (PostgreSQL requis)"
)
def test_base_existante_accepte_les_nouveaux_postes_apres_demarrage() -> None:
    assert TEST_DATABASE_URL is not None
    schema = f"test_{uuid.uuid4().hex[:10]}"
    url = make_conninfo(TEST_DATABASE_URL, options=f"-c search_path={schema}")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
        try:
            init_db(url)
            # Base d'avant les nouveaux postes : l'ancienne liste de la contrainte.
            admin.execute(f"ALTER TABLE {schema}.players DROP CONSTRAINT players_position_check")
            admin.execute(f"ALTER TABLE {schema}.players ALTER COLUMN position TYPE varchar(12)")
            admin.execute(
                f"ALTER TABLE {schema}.players ADD CONSTRAINT players_position_check CHECK "
                "(position IN ('top', 'jungle', 'mid', 'adc', 'support', 'fill', 'coach', "
                "'manager', 'analyst', 'other'))"
            )
            insert = f"INSERT INTO {schema}.players (handle, position) VALUES ('Mode', 'stylist')"
            with pytest.raises(psycopg.errors.CheckViolation):
                admin.execute(insert)
            init_db(url)
            init_db(url)  # idempotent
            admin.execute(insert)
            admin.execute(
                f"INSERT INTO {schema}.players (handle, position) VALUES ('Com', 'community_manager')"
            )
            with pytest.raises(psycopg.errors.CheckViolation):
                admin.execute(
                    f"INSERT INTO {schema}.players (handle, position) VALUES ('X', 'roi')"
                )
        finally:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


def test_actualites_deja_publiees_ne_sont_pas_annoncees_au_demarrage() -> None:
    avant = {"posts": {"id", "title", "published_at"}}
    [marquage] = backfill_statements(avant)
    assert "UPDATE posts SET announced_at = now()" in marquage
    assert "published_at IS NOT NULL" in marquage
    # Colonne déjà créée (démarrage suivant) ou base vierge : rien à marquer.
    assert backfill_statements({"posts": {"id", "announced_at"}}) == []
    assert backfill_statements({}) == []


def test_contrainte_des_formats_de_phase_accepte_le_format_libre() -> None:
    ancienne = (
        "event_stages_format_check",
        (
            "CHECK (((format)::text = ANY ((ARRAY['single_elimination'::character varying, "
            "'double_elimination'::character varying, 'round_robin'::character varying, "
            "'league'::character varying])::text[])))"
        ),
    )
    drop, add = check_statements("event_stages", "format", ancienne)
    assert "DROP CONSTRAINT" in drop and "event_stages_format_check" in drop
    assert "'free'" in add and "'league'" in add
    # À jour (ou absente) : rien à faire.
    assert check_statements("event_stages", "format", (ancienne[0], add)) == []
    assert check_statements("event_stages", "format", None) == []
