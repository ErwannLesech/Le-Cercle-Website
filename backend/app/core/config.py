from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql://le_cercle:changeme@db:5432/le_cercle"
    secret_key: str = "changeme"
    riot_api_key: str = ""
    discord_client_id: str = ""
    discord_client_secret: str = ""
    twitch_client_id: str = ""
    twitch_client_secret: str = ""

    # Fréquence de synchronisation du classement SoloQ, en secondes.
    # Valeur de départ selon le DAT (§10, point encore ouvert) —
    # ajustable sans redéploiement.
    riot_sync_interval_seconds: int = 900

    class Config:
        env_file = ".env"


settings = Settings()
