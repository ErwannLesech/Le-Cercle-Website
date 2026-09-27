"""
Enregistre les commandes « slash » du bot Discord du classement.

À lancer une fois (puis à chaque fois qu'une commande change) :

    docker compose exec backend python -m app.cli.register_discord_commands

Enregistrées pour UN SEUL serveur (`DISCORD_LADDER_GUILD_ID`) : elles
apparaissent tout de suite, contrairement à des commandes globales (jusqu'à une
heure de propagation chez Discord). Un appel remplace TOUTE la liste : les
commandes qui ne sont plus décrites ici disparaissent — normal pour un « bulk
overwrite », c'est le fonctionnement documenté par Discord.
"""

import sys

import httpx

from app.core.config import settings
from app.services.discord_interactions import DISCORD_API, TIMEOUT_SECONDS, USER_AGENT

# Types d'option Discord (sous-ensemble utilisé ici).
OPTION_STRING = 3
OPTION_INTEGER = 4

COMMANDS = [
    {
        "name": "lier",
        "description": "Ajoute ton compte Riot au classement communauté du Cercle",
        "options": [
            {
                "name": "riot_id",
                "description": "Ton Riot ID, sous la forme Pseudo#TAG",
                "type": OPTION_STRING,
                "required": True,
            }
        ],
    },
    {
        "name": "delier",
        "description": "Retire du classement les comptes que tu as toi-même liés",
    },
    {
        "name": "rang",
        "description": "Affiche ton rang SoloQ (comptes liés par /lier)",
    },
    {
        "name": "classement",
        "description": "Affiche le haut du classement communauté",
        "options": [
            {
                "name": "top",
                "description": "Nombre de joueurs à afficher (défaut 10, max 25)",
                "type": OPTION_INTEGER,
                "required": False,
                "min_value": 1,
                "max_value": 25,
            }
        ],
    },
]


def main() -> int:
    missing = [
        name
        for name, value in {
            "DISCORD_LADDER_APP_ID": settings.discord_ladder_app_id,
            "DISCORD_LADDER_BOT_TOKEN": settings.discord_ladder_bot_token,
            "DISCORD_LADDER_GUILD_ID": settings.discord_ladder_guild_id,
        }.items()
        if not value
    ]
    if missing:
        print(f"Variables manquantes dans .env : {', '.join(missing)}", file=sys.stderr)
        return 2

    url = (
        f"{DISCORD_API}/applications/{settings.discord_ladder_app_id}"
        f"/guilds/{settings.discord_ladder_guild_id}/commands"
    )
    headers = {
        "Authorization": f"Bot {settings.discord_ladder_bot_token}",
        "User-Agent": USER_AGENT,
    }
    response = httpx.put(url, json=COMMANDS, headers=headers, timeout=TIMEOUT_SECONDS)
    if not response.is_success:
        print(f"Échec ({response.status_code}) : {response.text}", file=sys.stderr)
        return 1

    registered = response.json()
    print(f"{len(registered)} commande(s) enregistrée(s) sur le serveur :")
    for command in registered:
        print(f"  /{command['name']} — {command['description']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
