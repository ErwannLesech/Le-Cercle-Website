import re
from typing import Literal, get_args
from urllib.parse import urlparse

from pydantic import BaseModel, Field, ValidationInfo, field_validator

# Rôles proposés dans le formulaire de recrutement. Point isolé : c'est ICI (et
# dans la contrainte CHECK de `applications.role_sought`, cf. db/schema.py, ainsi
# que dans frontend/src/data/recruitment.ts) que se modifie la liste si le client
# en décide autrement. « coach » désigne ici un poste à pourvoir dans la
# structure, sans rapport avec le service de coaching payant du Lot 2.
# Décision développeur du 2026-09-20 : élargit les 4 rôles du DAT §4.1.6
# (joueur, staff, community manager, créateur) — à valider avec le client.
ApplicationRole = Literal[
    "player",
    "coach",
    "analyst",
    "manager",
    "staff",
    "community_manager",
    "creator",
    "design_video",
    "other",
]
APPLICATION_ROLES: tuple[str, ...] = get_args(ApplicationRole)

# Libellés lus par l'équipe dans les notifications (Discord, email). Ceux du site,
# bilingues, sont dans frontend/src/i18n/translations.ts.
ROLE_LABELS_FR: dict[str, str] = {
    "player": "Joueur",
    "coach": "Coach",
    "analyst": "Analyste",
    "manager": "Manager",
    "staff": "Staff / organisation",
    "community_manager": "Community manager",
    "creator": "Créateur / streamer",
    "design_video": "Design & vidéo",
    "other": "Autre",
}

# Rôles pour lesquels le lien est indispensable : OP.GG du joueur (rang, historique),
# chaîne Twitch/YouTube du créateur (alimente la page Créateurs une fois validée).
LINK_REQUIRED_ROLES = frozenset({"player", "creator"})

HANDLE_MIN, HANDLE_MAX = 2, 60
CONTACT_MIN, CONTACT_MAX = 3, 200
MOTIVATION_MIN, MOTIVATION_MAX = 20, 2000

# Caractères de contrôle (sauf saut de ligne et tabulation) et « surcharges » de sens
# de lecture (U+202A–202E, U+2066–2069) : ils permettent de maquiller un texte.
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]")
_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


def _one_line(value: str) -> str:
    """Espaces normalisés sur une seule ligne (jamais de saut de ligne dans un pseudo ou un contact)."""
    return " ".join(_CONTROL_CHARS.sub("", value).split())


def _http_url(value: object) -> str | None:
    """Accepte uniquement http(s) : rejette `javascript:`, `data:`, etc. Vide → None."""
    if value is not None and not isinstance(value, str):
        raise ValueError("doit être une adresse http(s) valide")
    value = (value or "").strip()
    if not value:
        return None
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or re.search(r"\s", value):
        raise ValueError("doit être une adresse http(s) valide")
    return value


def contact_email(contact: str) -> str | None:
    """L'adresse email du candidat si son moyen de contact en est une (sert au « Répondre à »)."""
    return contact if _EMAIL.fullmatch(contact) else None


class ApplicationIn(BaseModel):
    """Candidature saisie par n'importe quel visiteur (aucun compte requis)."""

    role_sought: ApplicationRole
    # Pseudo ; pour un joueur, idéalement son Riot ID.
    handle: str = Field(max_length=HANDLE_MAX * 3)
    # Pseudo Discord ou email : sert à répondre au candidat.
    contact: str = Field(max_length=CONTACT_MAX * 3)
    motivation: str = Field(max_length=MOTIVATION_MAX * 3)
    # `validate_default` : le validateur doit aussi s'exécuter quand le lien est omis
    # (un joueur sans lien doit être refusé).
    link: str | None = Field(default=None, max_length=500, validate_default=True)
    # Consentement explicite (RGPD) : la candidature est refusée sans lui.
    consent: bool
    # Piège à robots : champ invisible pour les humains, que seuls les scripts remplissent
    # (cf. app/api/applications.py). Jamais enregistré. Tronqué plutôt que refusé : un
    # robot ne doit pas apprendre, par une erreur, qu'il est tombé dans le piège.
    website: str | None = None

    @field_validator("website", mode="before")
    @classmethod
    def _honeypot(cls, value: object) -> str | None:
        return str(value)[:200] if value else None

    @field_validator("handle", mode="after")
    @classmethod
    def _handle(cls, value: str) -> str:
        value = _one_line(value)
        if not HANDLE_MIN <= len(value) <= HANDLE_MAX:
            raise ValueError(f"entre {HANDLE_MIN} et {HANDLE_MAX} caractères")
        return value

    @field_validator("contact", mode="after")
    @classmethod
    def _contact(cls, value: str) -> str:
        value = _one_line(value)
        if not CONTACT_MIN <= len(value) <= CONTACT_MAX:
            raise ValueError(f"entre {CONTACT_MIN} et {CONTACT_MAX} caractères")
        return value

    @field_validator("motivation", mode="after")
    @classmethod
    def _motivation(cls, value: str) -> str:
        value = _CONTROL_CHARS.sub("", value.replace("\r\n", "\n").replace("\r", "\n")).strip()
        if not MOTIVATION_MIN <= len(value) <= MOTIVATION_MAX:
            raise ValueError(f"entre {MOTIVATION_MIN} et {MOTIVATION_MAX} caractères")
        return value

    @field_validator("link", mode="before")
    @classmethod
    def _link(cls, value: object, info: ValidationInfo) -> str | None:
        link = _http_url(value)
        # `role_sought` est validé avant `link` (ordre des champs) ; absent s'il est invalide.
        if link is None and info.data.get("role_sought") in LINK_REQUIRED_ROLES:
            raise ValueError("un lien est nécessaire pour ce rôle")
        return link

    @field_validator("consent")
    @classmethod
    def _consent(cls, value: bool) -> bool:
        if not value:
            raise ValueError("le consentement est nécessaire pour envoyer une candidature")
        return value


class ApplicationReceipt(BaseModel):
    """Accusé de réception : rien d'autre n'est renvoyé au visiteur (ni identifiant, ni contenu)."""

    received: bool = True
