"""Import d'images : administration, et contributeurs certifiés (couverture de leur actualité)."""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.api.deps import ContributorUser, EventsUser, StaffUser
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.services import media

admin_router = APIRouter(prefix="/api/admin/media", tags=["administration"])
community_router = APIRouter(prefix="/api/community/media", tags=["actualités de la communauté"])

ONE_HOUR_SECONDS = 3600
_upload_limiter = SlidingWindowLimiter(ONE_HOUR_SECONDS)


class MediaOut(BaseModel):
    url: str


async def _save(file: UploadFile, document: bool = False) -> MediaOut:
    try:
        url = await (media.save_document(file) if document else media.save_upload(file))
    except media.UploadTooLarge as error:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, str(error)) from error
    except media.UploadRejected as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(error)) from error
    return MediaOut(url=url)


@admin_router.post("", status_code=status.HTTP_201_CREATED)
async def upload_media(file: Annotated[UploadFile, File()], _: StaffUser) -> MediaOut:
    return await _save(file)


@admin_router.post("/document", status_code=status.HTTP_201_CREATED)
async def upload_document(file: Annotated[UploadFile, File()], _: EventsUser) -> MediaOut:
    """Règlement d'une compétition en PDF (téléchargeable depuis la page de l'événement)."""
    return await _save(file, document=True)


@community_router.post("", status_code=status.HTTP_201_CREATED)
async def upload_community_media(
    file: Annotated[UploadFile, File()], user: ContributorUser
) -> MediaOut:
    """Couverture d'une actualité de la communauté : plafonnée par compte (stockage)."""
    if not _upload_limiter.allow(str(user["id"]), settings.community_max_uploads_per_hour):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop d'images importées en peu de temps. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR_SECONDS)},
        )
    return await _save(file)
