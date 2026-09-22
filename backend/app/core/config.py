from typing import Literal

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql://le_cercle:changeme@db:5432/le_cercle"
    secret_key: str = "changeme"
    riot_api_key: str = ""
    discord_client_id: str = ""
    discord_client_secret: str = ""
    twitch_client_id: str = ""
    twitch_client_secret: str = ""
    # --- Créateurs : statut « En direct » via Twitch EventSub (webhooks) ---
    # Adresse PUBLIQUE en https:// que Twitch appelle : https://<domaine>/api/twitch/eventsub.
    # Secret partagé (10 à 100 caractères) qui signe chaque notification. Tant que l'un des
    # deux (ou les identifiants Twitch ci-dessus) manque, le suivi est simplement inactif :
    # le roster fonctionne, seul le badge « En direct » n'est pas automatique
    # (cf. docs/createurs-twitch.md).
    twitch_eventsub_callback_url: str = ""
    twitch_eventsub_secret: str = ""

    # --- Connexion Discord (OAuth2, scope `identify` uniquement) ---
    # URL de retour déclarée dans le portail développeur Discord. En développement
    # elle passe par le proxy de Vite (même origine que le site, donc mêmes cookies) ;
    # en production : https://<domaine>/api/auth/discord/callback.
    discord_redirect_uri: str = "http://localhost:5173/api/auth/discord/callback"
    # Identifiants Discord (séparés par des virgules) promus administrateurs à leur
    # connexion. Ne rétrograde jamais : retirer un admin se fait en base (users.is_admin).
    admin_discord_ids: str = ""
    session_max_age_seconds: int = 60 * 60 * 24 * 14
    # À mettre à true en production (HTTPS) : le cookie de session n'est alors
    # jamais envoyé en clair.
    session_cookie_secure: bool = False
    # Version des conditions acceptées à l'inscription (enregistrée dans
    # users.terms_version). À changer quand les CGU évoluent.
    terms_version: str = "2026-09-19-brouillon"

    # Crée les tables et colonnes manquantes à chaque démarrage du backend
    # (cf. app/db/init_db.py). Mettre DB_AUTO_INIT=false pour désactiver.
    db_auto_init: bool = True

    # Fréquence de synchronisation du classement SoloQ, en secondes.
    # Valeur de départ selon le DAT (§10, point encore ouvert) —
    # ajustable sans redéploiement.
    riot_sync_interval_seconds: int = 900

    # --- Recrutement : candidatures du formulaire public ---
    # Chaque candidature est enregistrée en base, puis signalée à l'équipe par le
    # bot Discord du Cercle ET par email. Chaque canal est indépendant : laissé
    # vide, il est simplement désactivé (cf. docs/notifications-recrutement.md).
    #
    # Bot Discord : jeton du bot + salon (privé) où il publie. Le bot n'utilise que
    # l'API REST (aucune connexion gateway) : il apparaît « hors ligne », c'est normal.
    discord_bot_token: str = ""
    discord_recruitment_channel_id: str = ""
    # Rôle mentionné à chaque candidature (facultatif ; vide = aucune mention).
    discord_recruitment_role_id: str = ""
    # Email (SMTP). Actif seulement si smtp_host ET recruitment_email_to sont renseignés.
    smtp_host: str = ""
    smtp_port: int = 587
    # starttls (port 587), ssl (port 465) ou none (relais local de confiance uniquement).
    smtp_security: Literal["starttls", "ssl", "none"] = "starttls"
    smtp_user: str = ""
    smtp_password: str = ""
    # Expéditeur ; à défaut, smtp_user.
    smtp_from: str = ""
    # Destinataires (séparés par des virgules) des candidatures.
    recruitment_email_to: str = ""
    # Durée de conservation d'une candidature non acceptée (DAT §4.1.6 / §10 :
    # point encore ouvert, 12 à 24 mois évoqués) — réglage isolé, sans migration.
    application_retention_days: int = 365
    # Anti-spam du formulaire public : plafond par adresse IP, puis global, par heure.
    application_max_per_ip_per_hour: int = 5
    application_max_per_hour: int = 40

    class Config:
        # Un seul .env.example de référence, à la racine du dépôt : en Docker
        # (usage documenté), les variables réelles injectées par
        # `env_file: .env` dans docker-compose.yml priment de toute façon sur
        # tout fichier .env lu ici. Hors Docker (backend lancé directement),
        # "../.env" retrouve le .env racine ; un backend/.env local reste
        # possible pour surcharger ponctuellement une valeur.
        env_file = ("../.env", ".env")

    @property
    def admin_discord_id_set(self) -> frozenset[str]:
        return frozenset(part.strip() for part in self.admin_discord_ids.split(",") if part.strip())

    @property
    def recruitment_email_recipients(self) -> list[str]:
        return [part.strip() for part in self.recruitment_email_to.split(",") if part.strip()]


settings = Settings()
