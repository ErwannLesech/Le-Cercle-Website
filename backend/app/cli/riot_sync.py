"""
Synchronisation Riot en ligne de commande — pour déclencher une mise à jour
quand on le décide, sans passer par le site.

Depuis le dépôt (Docker) :

    docker compose exec backend python -m app.cli.riot_sync list
    docker compose exec backend python -m app.cli.riot_sync add "Pseudo#EUW" --player R-One --main
    docker compose exec backend python -m app.cli.riot_sync sync --all
    docker compose exec backend python -m app.cli.riot_sync sync --riot-id "Pseudo#EUW" --scope full
    docker compose exec backend python -m app.cli.riot_sync status

`sync` travaille DANS ce processus (il n'envoie rien à la file du backend) et
affiche l'avancement compte par compte. Il passe par le même limiteur de débit
que le reste : avec une clé de développement, compter environ une minute pour
cinq comptes en périmètre complet, et bien davantage au premier passage, quand
tout l'historique est à télécharger. C'est normal : le script attend.

Attention : lancé pendant que le backend synchronise de son côté, on additionne
deux débits vers Riot, que le limiteur — propre à chaque processus — ne voit
pas. Éviter de faire les deux en même temps tant que la clé est une clé de
développement (RIOT_SYNC_ENABLED=false par défaut, justement).
"""

import argparse
import logging
import sys
from typing import Any
from uuid import UUID

import psycopg

from app.core.config import settings
from app.core.rate_limiter import get_limiter
from app.db.session import connect
from app.models.riot import RiotAccountIn, parse_riot_id, riot_id
from app.services import riot_accounts, riot_api, riot_refresh, teams

logger = logging.getLogger("riot-sync")


def _print_account(account: dict[str, Any]) -> None:
    rank = account["tier"]
    if account["division"]:
        rank = f"{rank} {account['division']}"
    player = f" — {account['player_handle']}" if account["player_handle"] else ""
    live = " — en jeu" if account["is_in_game"] else ""
    error = f" — ERREUR : {account['refresh_error']}" if account["refresh_error"] else ""
    print(
        f"  {riot_id(account['game_name'], account['tag_line']):<28} {rank:<16}"
        f" {account['league_points']:>4} LP  {account['wins']}V/{account['losses']}D"
        f"{player}{live}{error}"
    )


def _resolve_player(conn: psycopg.Connection, reference: str) -> UUID:
    """Un joueur désigné par son identifiant ou, plus simplement, par son pseudo."""
    try:
        player_id = UUID(reference)
    except ValueError:
        player = teams.get_player_by_handle(conn, reference)
        if player is None:
            raise SystemExit(f"Aucun joueur nommé « {reference} »") from None
        return player["id"]
    if teams.get_player(conn, player_id) is None:
        raise SystemExit(f"Aucun joueur d'identifiant {reference}")
    return player_id


def command_list(conn: psycopg.Connection, _: argparse.Namespace) -> int:
    accounts = riot_accounts.list_admin(conn)
    print(f"{len(accounts)} compte(s) enregistré(s) :")
    for account in accounts:
        _print_account(account)
    return 0


def command_add(conn: psycopg.Connection, args: argparse.Namespace) -> int:
    parse_riot_id(args.riot_id)  # échoue tout de suite si la forme est fausse
    data = RiotAccountIn(
        riot_id=args.riot_id,
        platform=args.platform,
        display_name=args.display_name,
        player_id=_resolve_player(conn, args.player) if args.player else None,
        is_main=args.main,
        source="admin",
    )
    try:
        account = riot_refresh.add_account(conn, data)
    except riot_accounts.DuplicateAccount:
        print(f"Déjà enregistré : {args.riot_id}", file=sys.stderr)
        return 1
    except riot_api.RiotError as error:
        print(f"Riot : {error}", file=sys.stderr)
        return 2
    print(f"Ajouté : {riot_id(account['game_name'], account['tag_line'])}")
    if not args.no_refresh:
        riot_refresh.refresh_accounts(
            conn, [account], riot_refresh.scope_of("full"), force=True, on_result=_report
        )
        refreshed = riot_accounts.get(conn, account["id"])
        if refreshed is not None:
            _print_account(refreshed)
    return 0


def _report(result: riot_refresh.RefreshResult) -> None:
    mark = {"ok": "ok", "skipped": "ignoré (rafraîchi récemment)", "error": "ERREUR"}
    detail = f" — {result.error}" if result.error else ""
    print(f"  {result.riot_id:<28} {mark.get(result.status, result.status)}{detail}")


def command_sync(conn: psycopg.Connection, args: argparse.Namespace) -> int:
    if not riot_api.is_configured():
        print("Aucune clé Riot configurée (RIOT_API_KEY).", file=sys.stderr)
        return 2
    if args.riot_id:
        accounts = []
        for value in args.riot_id:
            game_name, tag_line = parse_riot_id(value)
            found = [
                account
                for account in riot_accounts.list_admin(conn)
                if (account["game_name"].lower(), account["tag_line"].upper())
                == (game_name.lower(), tag_line)
            ]
            if not found:
                print(f"Compte inconnu : {value}", file=sys.stderr)
                return 1
            accounts.extend(found)
    else:
        accounts = riot_accounts.list_ladder(conn, visible_only=not args.hidden_too)

    scope = riot_refresh.scope_of(args.scope)
    print(
        f"Synchronisation de {len(accounts)} compte(s), périmètre « {args.scope} »"
        f"{' (forcée)' if args.force else ''} — plafonds : {settings.riot_rate_limits}"
    )
    results = riot_refresh.refresh_accounts(
        conn, accounts, scope, force=args.force, on_result=_report
    )
    errors = sum(1 for result in results if result.status == "error")
    skipped = sum(1 for result in results if result.status == "skipped")
    print(
        f"Terminé : {len(results) - errors - skipped} à jour, "
        f"{skipped} ignoré(s), {errors} en erreur."
    )
    return 1 if errors else 0


def command_status(conn: psycopg.Connection, _: argparse.Namespace) -> int:
    accounts = riot_accounts.list_admin(conn)
    print(f"Clé Riot configurée : {'oui' if riot_api.is_configured() else 'non'}")
    print(f"Plateforme par défaut : {settings.riot_platform}")
    print(f"Plafonds : {settings.riot_rate_limits}")
    periodic = "active" if settings.riot_sync_enabled else "inactive"
    print(
        f"Tâche périodique du backend : {periodic} (toutes les "
        f"{settings.riot_sync_interval_seconds} s, périmètre {settings.riot_sync_scope})"
    )
    failing = sum(1 for account in accounts if account["refresh_error"])
    print(f"Comptes : {len(accounts)}, dont {failing} en erreur")
    print(f"Limiteur (ce processus) : {get_limiter().snapshot()}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli.riot_sync",
        description="Synchronise les comptes Riot du Cercle (classement SoloQ, fiches joueurs).",
    )
    subcommands = parser.add_subparsers(dest="command", required=True)

    subcommands.add_parser("list", help="lister les comptes enregistrés").set_defaults(
        run=command_list
    )
    subcommands.add_parser("status", help="configuration et état du limiteur").set_defaults(
        run=command_status
    )

    add = subcommands.add_parser("add", help="ajouter un compte Riot")
    add.add_argument("riot_id", metavar="RIOT_ID", help="« Pseudo#EUW »")
    add.add_argument("--player", help="joueur à qui rattacher le compte (pseudo ou identifiant)")
    add.add_argument("--main", action="store_true", help="en faire le compte principal du joueur")
    add.add_argument("--platform", help=f"plateforme (défaut : {settings.riot_platform})")
    add.add_argument("--display-name", help="nom affiché au classement")
    add.add_argument(
        "--no-refresh", action="store_true", help="ne pas synchroniser juste après l'ajout"
    )
    add.set_defaults(run=command_add)

    sync = subcommands.add_parser("sync", help="rafraîchir les comptes")
    sync.add_argument(
        "--scope",
        default=riot_refresh.DEFAULT_SCOPE,
        choices=sorted(riot_refresh.SCOPES),
        help="ce qu'on va chercher (défaut : %(default)s)",
    )
    sync.add_argument(
        "--riot-id", action="append", help="limiter à ce compte (répétable) ; sinon, tous"
    )
    sync.add_argument(
        "--all", action="store_true", help="tous les comptes (comportement par défaut)"
    )
    sync.add_argument("--hidden-too", action="store_true", help="inclure les comptes masqués")
    sync.add_argument(
        "--force", action="store_true", help="ignorer le délai minimum entre deux rafraîchissements"
    )
    sync.set_defaults(run=command_sync)
    return parser


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    args = build_parser().parse_args(argv)
    with connect() as conn:
        return int(args.run(conn, args))


if __name__ == "__main__":
    raise SystemExit(main())
