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
    terms_version: str = "2026-11-10"

    # Crée les tables et colonnes manquantes à chaque démarrage du backend
    # (cf. app/db/init_db.py). Mettre DB_AUTO_INIT=false pour désactiver.
    db_auto_init: bool = True

    # Durée de conservation du journal d'audit (jours) ; passé ce délai, les lignes sont
    # purgées automatiquement (RGPD, cf. app/services/audit.py). Décision développeur du
    # 2026-09-30 : 12 mois, à valider avec le client.
    audit_retention_days: int = 365

    # --- Riot Games : classement SoloQ et profils des joueurs ---
    # Tout appel à l'API Riot passe par app/core/rate_limiter.py (CLAUDE.md,
    # contrainte n°1) : ces réglages décrivent le rythme autorisé, pas le code.
    #
    # Fréquence de la tâche périodique, en secondes. Décision développeur du
    # 2026-09-23 (point du DAT §10 tranché) : 5 minutes, avec l'indicateur « synchronisé
    # il y a Xmin » de la page Classement - ajustable sans redéploiement.
    riot_sync_interval_seconds: int = 300
    # true = synchronisation automatique au démarrage. Activé par défaut depuis le
    # 2026-09-23 : la page Classement affiche sa fraîcheur, ce qui rend une tâche
    # périodique utile même avec une clé de développement (qui expire toutes les
    # 24 h - si elle expire, chaque passage échoue et l'indicateur cesse d'avancer,
    # signal visible qu'il faut la renouveler). Budget documenté dans docs/joueurs-riot.md.
    riot_sync_enabled: bool = True
    # Périmètre de la tâche périodique (cf. SCOPES dans app/services/riot_refresh.py) :
    # « ladder » = rangs, partie en cours et parties SoloQ récentes - de quoi tenir à
    # jour le classement ET les fiches joueurs. « ranks » coûte un seul appel par compte.
    riot_sync_scope: str = "ladder"
    # --- Suivi « en direct » du roster (onglet « En ce moment » du classement) ---
    # Décision développeur du 2026-09-23 : tout le roster, toutes les 2 minutes - tient
    # dans le budget d'une clé de développement à côté du rafraîchissement ci-dessus
    # (~88 % du plafond combiné, cf. docs/joueurs-riot.md). Repose sur le même
    # limiteur/file que la synchronisation ladder : jamais de débit doublé.
    riot_live_sync_enabled: bool = True
    riot_live_sync_interval_seconds: int = 120
    # Plateforme par défaut des comptes ajoutés (euw1, eun1, na1…).
    riot_platform: str = "euw1"
    # Plafonds d'appels de la clé, « nombre/secondes » séparés par des virgules.
    # Valeurs d'une clé de DÉVELOPPEMENT : 20 appels / 1 s et 100 appels / 120 s.
    # Une clé de production a des plafonds bien plus élevés (à remplacer ici le
    # jour où Riot l'accorde, sans toucher au code).
    riot_rate_limits: str = "20/1,100/120"
    # Délai minimum entre deux rafraîchissements d'un même compte (garde-fou du
    # DAT §3.3). Une demande plus rapprochée est ignorée, sauf « force ».
    riot_account_min_refresh_seconds: int = 300
    # Identité (Riot ID, icône, niveau) : ces données bougent rarement, on ne les
    # redemande qu'au-delà de ce délai.
    riot_identity_max_age_seconds: int = 86_400
    # Nombre de parties récentes conservées par compte.
    riot_match_history_count: int = 10
    # Anti-abus du bouton « Actualiser » de la page Classement, par adresse IP et
    # par heure (la file d'attente et le délai minimum protègent déjà le quota Riot).
    riot_refresh_max_per_ip_per_hour: int = 20

    # --- Recrutement : candidatures du formulaire public ---
    # Chaque candidature est enregistrée en base, puis signalée à l'équipe par le
    # bot Discord du Cercle ET par email. Chaque canal est indépendant : laissé
    # vide, il est simplement désactivé (cf. docs/notifications-recrutement.md).
    #
    # Bot Discord : jeton du bot + salon (privé) où il publie. Le bot n'utilise que
    # l'API REST (aucune connexion gateway) : il apparaît « hors ligne », c'est normal.
    discord_bot_token: str = ""
    discord_recruitment_channel_id: str = ""
    # Rôles mentionnés à chaque candidature (facultatifs ; vide = pas de mention) :
    # « Recruteur » et « Chef recruteur ». Décision développeur du 2026-09-30, à
    # valider avec le client : le second s'ajoute à l'unique rôle d'origine.
    discord_recruitment_role_id: str = ""
    discord_recruitment_head_role_id: str = ""
    # Actualités de la communauté (décision développeur du 2026-10-07, à valider avec le
    # client) : chaque article soumis à confirmer est signalé par le MÊME bot (jeton
    # `discord_bot_token`) dans un salon à part, avec les rôles à mentionner. Facultatifs et
    # indépendants du recrutement : vide = pas de notification (l'article reste visible
    # dans la rubrique Actualités de l'administration).
    discord_moderation_channel_id: str = ""
    # Identifiants de rôles séparés par des virgules (ex. « 123…,456… »).
    discord_moderation_role_ids: str = ""
    # Annonce d'une actualité publiée (cf. app/services/post_announcements.py) : le bot Discord du
    # classement (`discord_ladder_bot_token`, il doit pouvoir écrire dans ce salon) publie un
    # message propre dans ce salon quand une actualité reste publiée `news_announce_delay_seconds`
    # (le temps de se raviser après un test). Vide = pas d'annonce.
    discord_news_channel_id: str = ""
    # Rôles à mentionner dans l'annonce, identifiants séparés par des virgules (facultatif).
    discord_news_role_ids: str = ""
    news_announce_delay_seconds: int = 180
    # Une actualité publiée depuis plus longtemps que ça n'est plus annoncée : une date
    # volontairement ancienne, ou une panne prolongée, ne ressort pas des mois plus tard.
    news_announce_max_age_seconds: int = 86_400
    news_announce_interval_seconds: int = 60
    # Plafond d'articles de la communauté en attente de confirmation, par auteur.
    community_max_pending_per_author: int = 3
    # Anti-abus des contributeurs, par compte et par heure : imports d'images.
    community_max_uploads_per_hour: int = 20
    # Anti-abus des notes : modifications de notes par compte et par heure.
    like_max_per_user_per_hour: int = 120
    # Adresse publique du site (https://<domaine>, sans « / » final) : sert aux liens
    # des messages Discord et de l'email. Vide = ces messages n'ont simplement pas de lien.
    site_url: str = ""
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
    # point encore ouvert, 12 à 24 mois évoqués) - réglage isolé, sans migration.
    application_retention_days: int = 365
    # Anti-spam du formulaire public : plafond par adresse IP, puis global, par heure.
    application_max_per_ip_per_hour: int = 5
    application_max_per_hour: int = 40

    # --- Bot Discord du classement : /lier /delier /rang /classement ------------
    # Décision développeur du 2026-09-27, à valider avec le client (ajout au DAT) :
    # ouvre le classement à la communauté du Discord, sans compte sur le site.
    # Application Discord séparée de celle du recrutement (cf. discord_bot_token
    # ci-dessus) : isole les accès, un jeton qui fuit ne compromet que ce bot.
    # « Interactions Endpoint » (HTTP pur, aucune connexion gateway) : le backend
    # reste un seul processus, comme le reste du projet (CLAUDE.md contrainte n°1).
    discord_ladder_app_id: str = ""
    # Clé publique Ed25519 de l'application (portail développeur, General
    # Information) : vérifie que chaque requête vient bien de Discord.
    discord_ladder_public_key: str = ""
    # Jeton du bot : sert uniquement à enregistrer les commandes (script CLI) et à
    # modifier la réponse différée (webhooks/{app_id}/{token}, lui, n'en a pas besoin).
    discord_ladder_bot_token: str = ""
    # Commandes enregistrées pour CE serveur seulement (instantané), plutôt que
    # globalement (jusqu'à une heure de propagation chez Discord).
    discord_ladder_guild_id: str = ""
    # Garde-fou : nombre de comptes Riot qu'une même personne (discord_id) peut
    # ajouter au classement communauté par /lier.
    discord_ladder_max_accounts_per_person: int = 2

    # --- Seuil de sécurité du classement (cf. app/services/capacity.py) ---
    # Nombre maximal de comptes Riot au classement. Atteint, les nouvelles liaisons en
    # self-service (page Compte, `/lier`) sont refusées ; l'administration, elle, n'est jamais
    # bloquée. Pour débloquer : relever cette valeur et redémarrer le backend (0 = pas de seuil).
    ladder_max_accounts: int = 100
    # Part du seuil (en %) à partir de laquelle un message prévient dans le salon de modération
    # (`discord_moderation_channel_id`), en mentionnant les administrateurs principaux.
    ladder_alert_percent: int = 80

    # --- Coaching payant (Lot 2, docs/coaching.md) ---------------------------------------
    # Garde-fou d'ouverture : false = /coaching, les profils et les routes publiques du coaching
    # répondent 404 sauf aux administrateurs du coaching et aux bêta-testeurs (`coaching_beta`) ;
    # rien dans la navigation ni le plan du site. Les paiements sont réels dans les deux cas.
    coaching_public: bool = False
    # Stripe Connect, appelé par l'API REST avec httpx (aucun SDK, cf. coaching_stripe_api.py).
    # Clé secrète de la PLATEFORME (sk_test_… en recette, sk_live_… en production).
    stripe_secret_key: str = ""
    # Version d'API envoyée dans l'en-tête `Stripe-Version` de chaque appel : figée ici pour que
    # le format des réponses ne change pas le jour où Stripe publie une nouvelle version.
    stripe_api_version: str = "2025-09-30.clover"
    # Secret de signature de l'endpoint webhook CONNECT (événements des comptes connectés) :
    # https://<domaine>/api/coaching/stripe/webhook. En local : `stripe listen
    # --forward-connect-to localhost:8000/api/coaching/stripe/webhook` le donne (whsec_…).
    stripe_connect_webhook_secret: str = ""
    # Salon Discord des alertes du coaching (litige, versement échoué, compte coach bloqué,
    # remboursement automatique, annulations répétées), publié par le bot de modération
    # (`discord_bot_token`). Vide = alertes seulement dans les logs.
    discord_coaching_alerts_channel_id: str = ""
    # Fréquence de la tâche périodique du coaching (expirations, rappels, purges), en secondes.
    coaching_task_interval_seconds: int = 60
    # Débogage : un coach peut réserver une séance chez lui. Sans effet avec une clé Stripe
    # de production (`sk_live_…`) : la règle reste alors active quoi qu'il arrive.
    coaching_allow_self_booking: bool = False

    class Config:
        # Un seul .env.example de référence, à la racine du dépôt : en Docker
        # (usage documenté), les variables réelles injectées par
        # `env_file: .env` dans docker-compose.yml priment de toute façon sur
        # tout fichier .env lu ici. Hors Docker (backend lancé directement),
        # "../.env" retrouve le .env racine ; un backend/.env local reste
        # possible pour surcharger ponctuellement une valeur.
        env_file = ("../.env", ".env")
        # Le .env racine sert aussi au frontend (VITE_*) : ces variables ne concernent pas le backend
        # et ne doivent pas l'empêcher de démarrer quand il est lancé hors Docker.
        extra = "ignore"

    @property
    def admin_discord_id_set(self) -> frozenset[str]:
        return frozenset(part.strip() for part in self.admin_discord_ids.split(",") if part.strip())

    @property
    def recruitment_role_ids(self) -> list[str]:
        """Rôles à mentionner (chef recruteur d'abord), identifiants valides seulement, sans doublon."""
        ids = (self.discord_recruitment_head_role_id, self.discord_recruitment_role_id)
        return list(dict.fromkeys(i.strip() for i in ids if i.strip().isdigit()))

    @property
    def moderation_role_ids(self) -> list[str]:
        """Rôles à mentionner pour une actualité à confirmer : identifiants valides, sans doublon."""
        parts = (part.strip() for part in self.discord_moderation_role_ids.split(","))
        return list(dict.fromkeys(part for part in parts if part.isdigit()))

    @property
    def news_role_ids(self) -> list[str]:
        """Rôles à mentionner dans l'annonce d'une actualité : identifiants valides, sans doublon."""
        parts = (part.strip() for part in self.discord_news_role_ids.split(","))
        return list(dict.fromkeys(part for part in parts if part.isdigit()))

    @property
    def public_site_url(self) -> str:
        url = self.site_url.strip().rstrip("/")
        return url if url.startswith(("https://", "http://")) else ""

    @property
    def stripe_configured(self) -> bool:
        return bool(self.stripe_secret_key.strip() and self.stripe_api_version.strip())

    @property
    def stripe_test_mode(self) -> bool:
        """Clé de test : les liens vers le tableau de bord Stripe passent par /test."""
        return self.stripe_secret_key.startswith(("sk_test_", "rk_test_"))

    @property
    def coaching_self_booking_allowed(self) -> bool:
        """Réservation chez soi : seulement si demandée ET avec une clé Stripe de test."""
        return self.coaching_allow_self_booking and self.stripe_test_mode

    @property
    def recruitment_email_recipients(self) -> list[str]:
        return [part.strip() for part in self.recruitment_email_to.split(",") if part.strip()]


settings = Settings()
