# Nettoyage COMPLET de la base de données - réservé aux tests.
#
# TOUT LE CODE DE CE FICHIER EST VOLONTAIREMENT COMMENTÉ : tant qu'on ne
# l'active pas, il ne fait rien, si bien qu'aucun import, aucun lancement
# accidentel ni aucun outil ne peut effacer la base.
#
# Pour l'utiliser lors des tests :
#   1. Décommenter le bloc entre les marqueurs DÉBUT et FIN
#      (VS Code : sélectionner le bloc, puis Ctrl+/).
#   2. Lancer, depuis le conteneur backend :
#        docker compose exec -e ALLOW_DB_CLEAN=yes backend python -m app.db.clean_db --truncate
#        docker compose exec -e ALLOW_DB_CLEAN=yes backend python -m app.db.clean_db --drop
#      --truncate : vide toutes les données, garde les tables.
#      --drop     : supprime les tables (elles seront recréées, vides, au
#                   prochain démarrage du backend par app/db/init_db.py).
#   3. Re-commenter le bloc avant de commiter.
#
# Ne touche QUE aux tables listées dans app/db/schema.py.
# NE JAMAIS l'activer sur une base de production.

# ===== DÉBUT DU CODE (à décommenter pour utiliser) =====
# import argparse
# import os
# import sys
#
# import psycopg
# from psycopg import sql
#
# from app.core.config import settings
# from app.db.schema import TABLES
#
#
# def _table_list() -> sql.Composed:
#     # "users", "riot_accounts", … : identifiants correctement échappés.
#     return sql.SQL(", ").join(sql.Identifier(name) for name in TABLES)
#
#
# def truncate_all(conn: psycopg.Connection) -> None:
#     """Vide toutes les tables du schéma (CASCADE gère les clés étrangères)."""
#     conn.execute(sql.SQL("TRUNCATE TABLE {} CASCADE").format(_table_list()))
#
#
# def drop_all(conn: psycopg.Connection) -> None:
#     """Supprime toutes les tables du schéma."""
#     conn.execute(sql.SQL("DROP TABLE IF EXISTS {} CASCADE").format(_table_list()))
#
#
# def main() -> int:
#     parser = argparse.ArgumentParser(description="Nettoie la base de données (tests uniquement).")
#     mode = parser.add_mutually_exclusive_group(required=True)
#     mode.add_argument("--truncate", action="store_true", help="vider les données, garder les tables")
#     mode.add_argument("--drop", action="store_true", help="supprimer les tables")
#     args = parser.parse_args()
#
#     # Garde-fou : une confirmation explicite est exigée à chaque lancement.
#     if os.getenv("ALLOW_DB_CLEAN") != "yes":
#         print("Refusé : définir ALLOW_DB_CLEAN=yes pour confirmer.", file=sys.stderr)
#         return 1
#
#     with psycopg.connect(settings.database_url) as conn:
#         if args.drop:
#             drop_all(conn)
#             print(f"Tables supprimées : {', '.join(TABLES)}")
#         else:
#             truncate_all(conn)
#             print(f"Tables vidées : {', '.join(TABLES)}")
#     return 0
#
#
# if __name__ == "__main__":
#     raise SystemExit(main())
# ===== FIN DU CODE =====
