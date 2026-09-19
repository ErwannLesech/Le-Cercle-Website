from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql://le_cercle:changeme@db:5432/le_cercle"
    secret_key: str = "changeme"
    riot_api_key: str = ""
    discord_client_id: str = ""
    discord_client_secret: str = ""
    twitch_client_id: str = ""
    twitch_client_secret: str = ""

    # Crée les tables et colonnes manquantes à chaque démarrage du backend
    # (cf. app/db/init_db.py). Mettre DB_AUTO_INIT=false pour désactiver.
    db_auto_init: bool = True

    # Fréquence de synchronisation du classement SoloQ, en secondes.
    # Valeur de départ selon le DAT (§10, point encore ouvert) —
    # ajustable sans redéploiement.
    riot_sync_interval_seconds: int = 900

    class Config:
        env_file = ".env"


settings = Settings()
