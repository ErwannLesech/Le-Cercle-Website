"""
Recrutement : envoi d'une candidature (`POST /api/applications`).

Route publique - aucun compte requis (DAT §4.1.6). La liste des candidatures dans
l'espace d'administration viendra ensuite ; en attendant, l'équipe les reçoit sur
Discord et par email (cf. app/services/notifications.py).
"""

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, status

from app.api.deps import Conn
from app.core.config import settings
from app.core.request_limit import SlidingWindowLimiter
from app.models.application import ApplicationIn, ApplicationReceipt
from app.services import applications, notifications

router = APIRouter(prefix="/api/applications", tags=["recrutement"])

ONE_HOUR_SECONDS = 3600
_per_ip = SlidingWindowLimiter(ONE_HOUR_SECONDS)
_overall = SlidingWindowLimiter(ONE_HOUR_SECONDS)


@router.post("", status_code=status.HTTP_201_CREATED)
def submit_application(
    data: ApplicationIn, request: Request, conn: Conn, background: BackgroundTasks
) -> ApplicationReceipt:
    # Piège à robots : le champ « website » est invisible pour un humain. Rempli, on
    # répond comme si tout allait bien, sans rien enregistrer ni notifier.
    if data.website:
        return ApplicationReceipt()

    # L'adresse IP vue par le backend est celle du reverse proxy tant que uvicorn n'est pas
    # configuré pour lui faire confiance (FORWARDED_ALLOW_IPS, cf. README) : sans cela, tous
    # les visiteurs partageraient le même plafond. Le plafond par IP est vérifié en premier :
    # une IP qui insiste n'épuise pas le plafond global.
    client_ip = request.client.host if request.client else "inconnue"
    if not _per_ip.allow(client_ip, settings.application_max_per_ip_per_hour) or not _overall.allow(
        "*", settings.application_max_per_hour
    ):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de candidatures envoyées depuis ta connexion. Réessaie plus tard.",
            headers={"Retry-After": str(ONE_HOUR_SECONDS)},
        )

    applications.purge_expired(conn)
    application = applications.create(conn, data)
    background.add_task(notifications.notify_new_application, application)
    return ApplicationReceipt()
