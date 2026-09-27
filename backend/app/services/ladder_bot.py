"""
Commandes du bot Discord du classement : /lier, /delier, /rang, /classement.

Ouvre le classement du site à la communauté du Discord (décision développeur du
2026-09-27, à valider avec le client) : un compte ajouté ici est un compte
COMMUNAUTÉ (`player_id` NULL, cf. CLAUDE.md contrainte n°9) — il apparaît au
classement du site, jamais sur une fiche joueur.

Chaque fonction est appelée en tâche de fond par `app/api/discord_interactions.py`
(la première réponse à Discord part avant, cf. ce module) et ouvre sa PROPRE
connexion (`app/db/session.connect`), comme le worker de `riot_queue.py` : il n'y
a pas de connexion « de requête » à réutiliser dans une tâche de fond.
"""

import logging
from typing import Any

from app.core.config import settings
from app.db import session
from app.models.riot import RiotAccountIn, riot_id
from app.services import riot_accounts, riot_api, riot_queue, riot_refresh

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


def link_account(*, discord_id: str, raw_riot_id: str) -> str:
    """
    Ajoute un compte communauté pour `discord_id`. Renvoie le texte de la réponse
    différée (succès ou message d'erreur, dans les deux cas compréhensible tel quel).
    """
    if not riot_api.is_configured():
        return "❌ Aucune clé Riot configurée sur le serveur : réessaie plus tard."
    try:
        data = RiotAccountIn(riot_id=raw_riot_id, discord_id=discord_id, source="bot", is_visible=True)
    except ValueError as error:
        return f"❌ {error}"

    with session.connect() as conn:
        existing = riot_accounts.count_by_discord_source(conn, discord_id, source="bot")
        if existing >= settings.discord_ladder_max_accounts_per_person:
            return (
                f"❌ Tu as déjà {existing} compte(s) lié(s) (maximum "
                f"{settings.discord_ladder_max_accounts_per_person}). Utilise `/delier` pour en retirer un."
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
    return (
        f"✅ **{riot_id(row['game_name'], row['tag_line'])}** ajouté au classement communauté.\n"
        "Ton rang apparaîtra sur le site et à `/rang` dans quelques minutes "
        "(le temps que la synchronisation passe)."
    )


# --- /delier --------------------------------------------------------------------


def unlink_accounts(*, discord_id: str) -> str:
    with session.connect() as conn:
        removed = riot_accounts.delete_by_discord_source(conn, discord_id, source="bot")
    if removed == 0:
        return "Tu n'as aucun compte lié par `/lier` à retirer."
    plural = "s" if removed > 1 else ""
    return f"✅ {removed} compte{plural} retiré{plural} du classement communauté."


# --- /rang --------------------------------------------------------------------


def show_rank(*, discord_id: str) -> str:
    with session.connect() as conn:
        accounts = riot_accounts.list_by_discord(conn, discord_id)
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
