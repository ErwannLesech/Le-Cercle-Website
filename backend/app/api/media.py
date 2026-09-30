"""Import d'images depuis l'administration (couverture d'une actualité)."""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.api.deps import StaffUser
from app.services import media

admin_router = APIRouter(prefix="/api/admin/media", tags=["administration"])


class MediaOut(BaseModel):
    url: str


@admin_router.post("", status_code=status.HTTP_201_CREATED)
async def upload_media(file: Annotated[UploadFile, File()], _: StaffUser) -> MediaOut:
    try:
        url = await media.save_upload(file)
    except media.UploadTooLarge as error:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, str(error)) from error
    except media.UploadRejected as error:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(error)) from error
    return MediaOut(url=url)
