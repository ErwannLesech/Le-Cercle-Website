"""
Worker de synchronisation du classement SoloQ (Riot API).

Contraintes issues du DAT (§3.3, §4.1.4, §8 de CLAUDE.md) :
- Ne JAMAIS appeler l'API Riot depuis une requête utilisateur : le
  rate-limit ne le permet pas.
- Ce worker tourne en tâche de fond, à intervalle régulier
  (RIOT_SYNC_INTERVAL_SECONDS), et met à jour un cache en base que
  l'API interroge ensuite normalement.
- Utilise pour l'instant une clé de développement (expire toutes les
  24h) en attendant l'obtention d'une clé Production — voir le risque
  correspondant dans le DAT (§8).
"""

import asyncio

from app.core.config import settings


async def sync_once() -> None:
    # TODO : pour chaque membre ayant lié un Riot ID (module Compte,
    # §4.1.2 du DAT) :
    #   1. Récupérer rang / LP / victoires-défaites / winrate / 5
    #      derniers champions joués (League-V4 + Match-V5)
    #   2. Récupérer le statut de partie en direct (Spectator-V5)
    #   3. Upsert en base (table `solo_q_rankings`)
    raise NotImplementedError


async def run_forever() -> None:
    while True:
        await sync_once()
        await asyncio.sleep(settings.riot_sync_interval_seconds)


if __name__ == "__main__":
    asyncio.run(run_forever())
