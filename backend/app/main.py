import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.api import applications, auth, creators, events, health, media, partners, posts, twitch
from app.core.config import settings
from app.db.init_db import init_db
from app.services import media as media_service

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.db_auto_init:
        # Dans un thread : la connexion (avec ses nouvelles tentatives) ne
        # doit pas bloquer la boucle d'événements.
        await asyncio.to_thread(init_db)
    if settings.secret_key == "changeme":
        logger.warning("SECRET_KEY n'est pas définie : les sessions ne sont pas sécurisées.")
    yield


app = FastAPI(title="Le Cercle API", version="0.1.0", lifespan=lifespan)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(posts.public_router)
app.include_router(posts.admin_router)
app.include_router(partners.public_router)
app.include_router(partners.admin_router)
app.include_router(events.public_router)
app.include_router(events.admin_router)
app.include_router(creators.public_router)
app.include_router(creators.admin_router)
app.include_router(twitch.router)
app.include_router(media.admin_router)
app.include_router(applications.router)
# Images envoyées depuis l'administration (cf. app/services/media.py).
app.mount("/media", StaticFiles(directory=media_service.UPLOADS_DIR), name="media")
