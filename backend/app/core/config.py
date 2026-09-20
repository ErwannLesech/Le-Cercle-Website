from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql://le_cercle:changeme@db:5432/le_cercle"
    secret_key: str = "changeme"
    riot_api_key: str = ""
    discord_client_id: str = ""
    discord_client_secret: str = ""
    twitch_client_id: str = ""
    twitch_client_secret: str = ""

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


settings = Settings()
