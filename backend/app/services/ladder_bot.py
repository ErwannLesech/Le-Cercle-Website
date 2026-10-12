"""
Commandes du bot Discord du classement : /lier, /delier, /rang, /classement.

Ouvre le classement du site à la communauté du Discord (décision développeur du
2026-09-27, à valider avec le client). `/lier` rattache le compte Riot à un
VRAI joueur (`players`, visible et gérable en administration), retrouvé ou créé
par identifiant Discord (`players.discord_id`, stable - jamais par pseudo, qui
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

from app.core.config import settings
from app.db import session
from app.models.riot import RiotAccountIn, parse_riot_id, riot_id
from app.services import audit, capacity, riot_accounts, riot_api, riot_queue, riot_refresh, teams
from app.services.discord_embeds import (
    error_reply,
    escape,
    ladder_embeds,
    notice,
    rank_embeds,
    reply,
)

logger = logging.getLogger("uvicorn.error")


LOCKED_MESSAGE = (
    "Ta fiche est verrouillée par la modération du Cercle : tu ne peux plus la modifier."
)

# --- /lier --------------------------------------------------------------------


def link_account(*, discord_id: str, raw_riot_id: str, display_name: str | None) -> dict[str, Any]:
    """
    Rattache un compte Riot au joueur de `discord_id` (retrouvé ou créé, cf. module).
    Renvoie la réponse différée (embed de succès ou d'erreur, dans les deux cas
    compréhensible tel quel).
    """
    if not riot_api.is_configured():
        return error_reply("Aucune clé Riot configurée sur le serveur : réessaie plus tard.")
    try:
        parse_riot_id(raw_riot_id)  # échoue tout de suite si la forme est fausse
    except ValueError as error:
        return error_reply(str(error))

    with session.connect() as conn:
        existing = teams.get_player_by_discord(conn, discord_id)
        if existing is not None and existing["is_locked"]:
            return error_reply(LOCKED_MESSAGE)
        # Plafond partagé avec la page Compte du site (`riot_accounts.SELF_SERVICE_SOURCES`) :
        # une même personne ne peut pas contourner la limite en mélangeant les deux canaux.
        linked = riot_accounts.count_self_service(conn, discord_id)
        if linked >= settings.discord_ladder_max_accounts_per_person:
            return error_reply(
                f"Tu as déjà {linked} compte(s) lié(s) (maximum "
                f"{settings.discord_ladder_max_accounts_per_person}). Utilise `/delier` pour en retirer un."
            )
        # Seuil de sécurité du classement entier (`capacity`), distinct du plafond par personne.
        if not capacity.has_room(conn):
            capacity.report(capacity.ladder_count(conn))
            return error_reply(capacity.FULL_MESSAGE)
        player, created_player = teams.get_or_create_player_by_discord(
            conn, discord_id, default_handle=display_name or f"Discord {discord_id}"
        )
        player_id = player["id"]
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
            return error_reply(
                f"Riot ID introuvable : `{data.riot_id}`. Vérifie l'orthographe et le tag (`Pseudo#TAG`)."
            )
        except riot_api.RiotAuthError:
            return error_reply("La clé Riot du serveur a expiré : préviens un administrateur.")
        except riot_api.RiotError as error:
            return error_reply(f"Riot n'a pas répondu correctement ({error}). Réessaie plus tard.")
        except riot_accounts.DuplicateAccount:
            return error_reply(
                "Ce compte Riot est déjà présent au classement (le tien ou celui de quelqu'un d'autre)."
            )

    # Rafraîchissement complet (rangs, partie en cours, historique) : mis en file
    # comme un ajout depuis l'administration, jamais d'appel Riot hors de la file/limiteur.
    riot_queue.submit("full", account_ids=[row["id"]], force=True, label="/lier Discord")
    with session.connect() as conn:
        capacity.report(capacity.ladder_count(conn))
        audit.record(
            conn,
            None,
            "link",
            "riot_account",
            entity_id=row["id"],
            entity_label=riot_id(row["game_name"], row["tag_line"]),
            changes={"joueur": {"avant": None, "apres": player["handle"]}},
            actor_label=display_name or f"Discord {discord_id}",
            role="bot",
        )
    fiche = "Fiche joueur créée." if created_player else "Ajouté à ta fiche joueur existante."
    return reply(
        notice(
            "Compte lié",
            f"**{escape(riot_id(row['game_name'], row['tag_line']))}** rejoint le classement.\n"
            f"{fiche}\n\n"
            "Ton rang apparaîtra sur le site et à `/rang` dans quelques minutes "
            "(le temps que la synchronisation passe).",
        )
    )


# --- /delier --------------------------------------------------------------------


def unlink_accounts(*, discord_id: str) -> dict[str, Any]:
    """Retire TOUS les comptes self-service de la personne, liés par `/lier` ou la page Compte."""
    with session.connect() as conn:
        player = teams.get_player_by_discord(conn, discord_id)
        if player is not None and player["is_locked"]:
            return error_reply(LOCKED_MESSAGE)
        linked = (
            [
                riot_id(a["game_name"], a["tag_line"])
                for a in riot_accounts.list_for_player(conn, player["id"], visible_only=False)
                if a["source"] in riot_accounts.SELF_SERVICE_SOURCES
                and a["discord_id"] == discord_id
            ]
            if player is not None
            else []
        )
        removed = riot_accounts.delete_self_service(conn, discord_id)
        if removed and player is not None:
            audit.record(
                conn,
                None,
                "unlink",
                "riot_account",
                entity_label=", ".join(linked) or None,
                changes={"joueur": {"avant": player["handle"], "apres": None}},
                actor_label=player["handle"],
                role="bot",
            )
            # La fiche ne disparaît que si elle redevient vide ET n'est rattachée à
            # AUCUNE équipe ni cochée staff global ET que la personne n'a pas de compte sur le
            # site (sa fiche est alors son profil) : un joueur de la structure ou du staff
            # garde sa fiche même sans plus aucun compte Riot.
            remaining = riot_accounts.list_for_player(conn, player["id"], visible_only=False)
            if (
                not remaining
                and not player["teams"]
                and not player["is_global_staff"]
                and not teams.has_site_account(conn, discord_id)
            ):
                teams.delete_player(conn, player["id"])
    if removed == 0:
        return error_reply(
            "Tu n'as aucun compte lié par `/lier` ou la page Compte du site à retirer."
        )
    plural = "s" if removed > 1 else ""
    return reply(
        notice(
            f"Compte{plural} retiré{plural}",
            f"{removed} compte{plural} retiré{plural} du classement.",
        )
    )


# --- /rang --------------------------------------------------------------------


def show_rank(*, discord_id: str) -> dict[str, Any]:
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
        return error_reply(
            "Aucun compte lié. Utilise `/lier riot_id:Pseudo#TAG` pour rejoindre le classement."
        )
    return reply(*rank_embeds(accounts))


# --- /classement --------------------------------------------------------------------


def show_ladder(*, top: int) -> dict[str, Any]:
    with session.connect() as conn:
        accounts = riot_accounts.list_ladder(conn)[:top]
    if not accounts:
        return error_reply("Le classement est vide pour le moment.")
    return reply(*ladder_embeds(accounts))
