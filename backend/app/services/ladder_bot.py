"""
Commandes du bot Discord du classement : /lier, /delier, /rang, /classement.

Ouvre le classement du site à la communauté du Discord (décision développeur du
2026-09-27, à valider avec le client). `/lier` rattache le compte Riot à un
VRAI joueur (`players`, visible et gérable en administration), retrouvé ou créé
par identifiant Discord (`players.discord_id`, stable — jamais par pseudo, qui
peut changer) :

- un joueur existe déjà pour ce Discord (un joueur de la structure qui a lié
  ses comptes, ou un joueur communauté d'un précédent `/lier`) → le compte s'y
  ajoute, jamais de doublon ;
- sinon, un nouveau joueur COMMUNAUTÉ est créé à la volée (`team_id` NULL,
  `is_global_staff` false) : il n'apparaît PAS dans la section « sans équipe »
  de la page publique Équipes (réservée au staff explicitement coché), mais
  existe et se gère normalement en administration dès sa création.

`/delier` ne supprime la fiche que si elle redevient vide ET qu'elle n'est
rattachée à AUCUNE équipe : un joueur de la structure qui délie tous ses
comptes (ou un staff global) garde sa fiche, prête à recevoir un nouveau
compte plus tard.

Chaque fonction est appelée en tâche de fond par `app/api/discord_interactions.py`
(la première réponse à Discord part avant, cf. ce module) et ouvre sa PROPRE
connexion (`app/db/session.connect`), comme le worker de `riot_queue.py` : il n'y
a pas de connexion « de requête » à réutiliser dans une tâche de fond.
"""

import logging
from typing import Any
from uuid import UUID

import psycopg

from app.core.config import settings
from app.db import session
from app.models.player import PlayerIn
from app.models.riot import RiotAccountIn, parse_riot_id, riot_id
from app.services import riot_accounts, riot_api, riot_queue, riot_refresh, teams

logger = logging.getLogger("uvicorn.error")


def _rank_line(account: dict[str, Any]) -> str:
    tier, division = account["tier"], account["division"]
    if not tier or tier == "UNRANKED":
        return "Non classé"
    label = tier.capitalize()
    if division:
        label += f" {division}"
    return f"{label} — {account['league_points']} LP ({account['wins']}V/{account['losses']}D)"


def _display(account: dict[str, Any]) -> str:
    return account["display_name"] or riot_id(account["game_name"], account["tag_line"])


# --- /lier --------------------------------------------------------------------


def _resolve_player(
    conn: psycopg.Connection, *, discord_id: str, display_name: str | None
) -> tuple[UUID, bool]:
    """
    Le joueur de ce Discord, retrouvé par `players.discord_id` ou créé à la volée.

    Renvoie `(player_id, created)` : `created` sert à choisir le message de
    `/lier` (« créé » ou « rattaché à ta fiche existante »).
    """
    existing = teams.get_player_by_discord(conn, discord_id)
    if existing is not None:
        return existing["id"], False
    handle = display_name or f"Discord {discord_id}"
    player = teams.create_player(
        conn,
        PlayerIn(handle=handle, discord_id=discord_id, team_id=None, is_global_staff=False),
    )
    return player["id"], True


def link_account(*, discord_id: str, raw_riot_id: str, display_name: str | None) -> str:
    """
    Rattache un compte Riot au joueur de `discord_id` (retrouvé ou créé, cf. module).
    Renvoie le texte de la réponse différée (succès ou message d'erreur, dans les
    deux cas compréhensible tel quel).
    """
    if not riot_api.is_configured():
        return "❌ Aucune clé Riot configurée sur le serveur : réessaie plus tard."
    try:
        parse_riot_id(raw_riot_id)  # échoue tout de suite si la forme est fausse
    except ValueError as error:
        return f"❌ {error}"

    with session.connect() as conn:
        linked = riot_accounts.count_by_discord_source(conn, discord_id, source="bot")
        if linked >= settings.discord_ladder_max_accounts_per_person:
            return (
                f"❌ Tu as déjà {linked} compte(s) lié(s) (maximum "
                f"{settings.discord_ladder_max_accounts_per_person}). Utilise `/delier` pour en retirer un."
            )
        player_id, created_player = _resolve_player(conn, discord_id=discord_id, display_name=display_name)
        # Compte principal seulement si le joueur n'en a encore aucun (jamais démettre
        # un compte déjà rattaché à la main, structure ou communauté).
        is_main = len(riot_accounts.list_for_player(conn, player_id, visible_only=False)) == 0
        data = RiotAccountIn(
            riot_id=raw_riot_id,
            discord_id=discord_id,
            player_id=player_id,
            is_main=is_main,
            source="bot",
            is_visible=True,
        )
        try:
            row = riot_refresh.add_account(conn, data)
        except riot_api.RiotNotFound:
            return f"❌ Riot ID introuvable : `{data.riot_id}`. Vérifie l'orthographe et le tag (`Pseudo#TAG`)."
        except riot_api.RiotAuthError:
            return "❌ La clé Riot du serveur a expiré : préviens un administrateur."
        except riot_api.RiotError as error:
            return f"❌ Riot n'a pas répondu correctement ({error}). Réessaie plus tard."
        except riot_accounts.DuplicateAccount:
            return "❌ Ce compte Riot est déjà présent au classement (le tien ou celui de quelqu'un d'autre)."

    # Rafraîchissement complet (rangs, partie en cours, historique) : mis en file
    # comme un ajout depuis l'administration, jamais d'appel Riot hors de la file/limiteur.
    riot_queue.submit("full", account_ids=[row["id"]], force=True, label="/lier Discord")
    fiche = "Fiche joueur créée." if created_player else "Ajouté à ta fiche joueur existante."
    return (
        f"✅ **{riot_id(row['game_name'], row['tag_line'])}** lié. {fiche}\n"
        "Ton rang apparaîtra sur le site et à `/rang` dans quelques minutes "
        "(le temps que la synchronisation passe)."
    )


# --- /delier --------------------------------------------------------------------


def unlink_accounts(*, discord_id: str) -> str:
    with session.connect() as conn:
        player = teams.get_player_by_discord(conn, discord_id)
        removed = riot_accounts.delete_by_discord_source(conn, discord_id, source="bot")
        if removed and player is not None:
            # La fiche ne disparaît que si elle redevient vide ET n'est rattachée à
            # AUCUNE équipe ni cochée staff global : un joueur de la structure ou du
            # staff garde sa fiche même sans plus aucun compte Riot.
            remaining = riot_accounts.list_for_player(conn, player["id"], visible_only=False)
            if not remaining and player["team_id"] is None and not player["is_global_staff"]:
                teams.delete_player(conn, player["id"])
    if removed == 0:
        return "Tu n'as aucun compte lié par `/lier` à retirer."
    plural = "s" if removed > 1 else ""
    return f"✅ {removed} compte{plural} retiré{plural} du classement."


# --- /rang --------------------------------------------------------------------


def show_rank(*, discord_id: str) -> str:
    """
    TOUS les comptes du joueur de ce Discord, pas seulement ceux ajoutés par `/lier` :
    un joueur de la structure a le plus souvent des comptes rattachés à la main par un
    administrateur (`riot_accounts.discord_id` alors vide, seul `players.discord_id`
    l'identifie). `riot_accounts.list_by_discord` reste un repli pour un compte dont le
    `discord_id` est renseigné sans qu'aucun joueur n'ait encore été retrouvé/créé pour
    lui (ne devrait plus arriver depuis que `/lier` résout toujours un joueur, mais ne
    fait pas de mal).
    """
    with session.connect() as conn:
        player = teams.get_player_by_discord(conn, discord_id)
        accounts = (
            riot_accounts.list_for_player(conn, player["id"])
            if player is not None
            else riot_accounts.list_by_discord(conn, discord_id)
        )
    if not accounts:
        return "Aucun compte lié. Utilise `/lier riot_id:Pseudo#TAG` pour rejoindre le classement."
    lines = [f"**{_display(account)}** — {_rank_line(account)}" for account in accounts]
    return "\n".join(lines)


# --- /classement --------------------------------------------------------------------


def show_ladder(*, top: int) -> str:
    with session.connect() as conn:
        accounts = riot_accounts.list_ladder(conn)[:top]
    if not accounts:
        return "Le classement est vide pour le moment."
    lines = [
        f"**{index}.** {_display(account)} — {_rank_line(account)}"
        for index, account in enumerate(accounts, start=1)
    ]
    return "\n".join(lines)
