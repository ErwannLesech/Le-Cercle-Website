import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.api import (
    admin_users,
    applications,
    audit,
    auth,
    coaching,
    coaching_admin,
    coaching_coach,
    creators,
    discord_interactions,
    events,
    health,
    media,
    partners,
    posts,
    riot,
    sitemap,
    teams,
    twitch,
)
from app.api.coaching_common import coaching_error_handler
from app.core.config import settings
from app.db import session
from app.db.init_db import init_db
from app.services import coaching_tasks, discord_bot, post_announcements, riot_api, riot_queue
from app.services import media as media_service
from app.services.coaching import CoachingError

logger = logging.getLogger("uvicorn.error")


async def _riot_sync_loop() -> None:
    """
    Tâche périodique du classement (DAT §3.3, CLAUDE.md contrainte n°1).

    Elle ne fait que DÉPOSER une demande dans la file : les appels à Riot ont
    lieu dans le thread de `riot_queue`, jamais dans la boucle d'événements. Une
    synchronisation plus longue que l'intervalle ne s'empile pas - la file
    dédoublonne les demandes identiques encore en attente.
    """
    for job in riot_queue.periodic_jobs():
        logger.info("Synchronisation Riot périodique déposée (%s)", job.id)
        await asyncio.sleep(settings.riot_sync_interval_seconds)


async def _riot_live_sync_loop() -> None:
    """
    Tâche périodique du suivi « en direct » (onglet « En ce moment » du classement).

    Passe par la même file que `_riot_sync_loop` (même limiteur, jamais de débit
    doublé) : les deux tâches se partagent simplement le même quota Riot.
    """
    for job in riot_queue.periodic_live_jobs():
        logger.info("Suivi « en direct » périodique déposé (%s)", job.id)
        await asyncio.sleep(settings.riot_live_sync_interval_seconds)


def _announce_news_once() -> None:
    with session.connect() as conn:
        post_announcements.announce_due(conn)


async def _news_announce_loop() -> None:
    """
    Annonce Discord des actualités restées publiées quelques minutes (cf.
    app/services/post_announcements.py). Les accès base et réseau tournent dans un thread, jamais
    dans la boucle d'événements ; une erreur ne doit pas arrêter la tâche.
    """
    while True:
        try:
            await asyncio.to_thread(_announce_news_once)
        except Exception:
            logger.exception("Annonce des actualités : erreur inattendue")
        await asyncio.sleep(settings.news_announce_interval_seconds)


def _coaching_tasks_once() -> None:
    with session.connect() as conn:
        coaching_tasks.run_once(conn)


async def _coaching_loop() -> None:
    """
    Tâche périodique du coaching (cf. app/services/coaching_tasks.py) : expirations des
    réservations non payées, rappels Discord, purges RGPD. Base et réseau dans un thread ; une
    erreur ne doit pas arrêter la tâche.
    """
    while True:
        try:
            await asyncio.to_thread(_coaching_tasks_once)
        except Exception:
            logger.exception("Coaching : erreur inattendue de la tâche périodique")
        await asyncio.sleep(settings.coaching_task_interval_seconds)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.db_auto_init:
        # Dans un thread : la connexion (avec ses nouvelles tentatives) ne
        # doit pas bloquer la boucle d'événements.
        await asyncio.to_thread(init_db)
    if settings.secret_key == "changeme":
        logger.warning("SECRET_KEY n'est pas définie : les sessions ne sont pas sécurisées.")

    riot_sync: asyncio.Task[None] | None = None
    riot_live_sync: asyncio.Task[None] | None = None
    if (
        settings.riot_sync_enabled or settings.riot_live_sync_enabled
    ) and not riot_api.is_configured():
        logger.warning(
            "RIOT_SYNC_ENABLED/RIOT_LIVE_SYNC_ENABLED actif(s) mais RIOT_API_KEY est vide : "
            "le classement ne sera pas synchronisé."
        )
    else:
        if settings.riot_sync_enabled or settings.riot_live_sync_enabled:
            riot_queue.start_worker()
        if settings.riot_sync_enabled:
            riot_sync = asyncio.create_task(_riot_sync_loop())
        if settings.riot_live_sync_enabled:
            riot_live_sync = asyncio.create_task(_riot_live_sync_loop())

    news_announce: asyncio.Task[None] | None = None
    if discord_bot.is_news_configured():
        news_announce = asyncio.create_task(_news_announce_loop())
        logger.info("Annonce Discord des actualités activée")
    else:
        # Sans cette ligne, l'absence d'annonce ne laisse aucune trace dans les logs.
        logger.warning(
            "Annonce Discord des actualités désactivée, réglage manquant : %s",
            ", ".join(discord_bot.missing_news_settings()),
        )
    # Toujours active : sans elle, une réservation non payée garderait son créneau indéfiniment.
    coaching_loop = asyncio.create_task(_coaching_loop())
    if not settings.stripe_configured:
        logger.warning("Coaching : STRIPE_SECRET_KEY absente, aucun paiement possible.")
    elif not settings.stripe_connect_webhook_secret:
        logger.warning(
            "Coaching : STRIPE_CONNECT_WEBHOOK_SECRET absent, les paiements ne seront confirmés "
            "qu'au retour de l'élève sur le site."
        )
    yield
    coaching_loop.cancel()
    if news_announce is not None:
        news_announce.cancel()
    if riot_sync is not None:
        riot_sync.cancel()
    if riot_live_sync is not None:
        riot_live_sync.cancel()
    riot_queue.stop_worker()


app = FastAPI(title="Le Cercle API", version="0.1.0", lifespan=lifespan)
app.add_exception_handler(CoachingError, coaching_error_handler)

app.include_router(health.router)
app.include_router(sitemap.router)
app.include_router(auth.router)
app.include_router(posts.public_router)
app.include_router(posts.admin_router)
app.include_router(posts.community_router)
app.include_router(partners.public_router)
app.include_router(partners.admin_router)
app.include_router(events.public_router)
app.include_router(events.admin_router)
app.include_router(creators.public_router)
app.include_router(creators.admin_router)
app.include_router(teams.public_router)
app.include_router(teams.admin_router)
app.include_router(riot.public_router)
app.include_router(riot.admin_router)
app.include_router(twitch.router)
app.include_router(media.admin_router)
app.include_router(media.community_router)
app.include_router(admin_users.router)
app.include_router(audit.router)
app.include_router(applications.router)
app.include_router(discord_interactions.router)
app.include_router(coaching.router)
app.include_router(coaching_coach.router)
app.include_router(coaching_admin.router)
# Images envoyées depuis l'administration (cf. app/services/media.py).
app.mount("/media", StaticFiles(directory=media_service.UPLOADS_DIR), name="media")
