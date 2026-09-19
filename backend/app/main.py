import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import health
from app.core.config import settings
from app.db.init_db import init_db


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    if settings.db_auto_init:
        # Dans un thread : la connexion (avec ses nouvelles tentatives) ne
        # doit pas bloquer la boucle d'événements.
        await asyncio.to_thread(init_db)
    yield


app = FastAPI(title="Le Cercle API", version="0.1.0", lifespan=lifespan)

app.include_router(health.router)
