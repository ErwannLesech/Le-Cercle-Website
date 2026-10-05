"""`/sitemap.xml` : la liste des pages publiques, pour Google (cf. app/services/sitemap.py)."""

from fastapi import APIRouter, Request, Response

from app.api.deps import Conn
from app.core.config import settings
from app.services import sitemap

router = APIRouter(tags=["référencement"])


def _base_url(request: Request) -> str:
    """`SITE_URL` si renseignée ; sinon l'hôte de la requête (Caddy le transmet tel quel)."""
    if settings.public_site_url:
        return settings.public_site_url
    host = request.headers.get("host", "localhost")
    local = host.startswith(("localhost", "127.0.0.1"))
    return f"{'http' if local else 'https'}://{host}"


@router.get("/sitemap.xml", include_in_schema=False)
def sitemap_xml(request: Request, conn: Conn) -> Response:
    xml = sitemap.build_sitemap(conn, _base_url(request))
    return Response(
        xml, media_type="application/xml", headers={"Cache-Control": "public, max-age=3600"}
    )
