"""
Schéma de la base de données du Lot 1 — source de vérité côté code.

Aligné sur `docs/Mapping_BDD_Le_Cercle_v1.1.xlsx` (onglet « Colonnes »).
Toute évolution du schéma se fait à la fois ici et dans ce classeur.

Ce module ne fait que DÉCRIRE le schéma et fabriquer le SQL correspondant
(`build_statements`). L'exécution est dans `app/db/init_db.py`.

Conventions :
- Chaque table a une clé primaire `id uuid` (cf. `PRIMARY_KEY`), non répétée
  dans les listes de colonnes ci-dessous.
- Chaque colonne est une paire (nom, définition SQL). Les noms sont en
  snake_case minuscule : PostgreSQL met en minuscules les identifiants non
  guillemetés, un nom comme « Description » serait donc une source de bugs.
- Valeurs fermées = `varchar` + `CHECK` (pas de type ENUM natif) : ajouter
  une valeur ne demande qu'une petite modification.
- `updated_at` n'est PAS mis à jour automatiquement par la base : c'est à
  l'application de l'écrire lors d'une modification.

Limite volontaire : le schéma est seulement COMPLÉTÉ (tables et colonnes
manquantes). Une colonne existante n'est jamais modifiée (type, contrainte,
nom) ni supprimée : ces changements passent par du SQL manuel ou, plus tard,
par un outil de migration.
"""

import re
from collections.abc import Mapping

PRIMARY_KEY = "id uuid PRIMARY KEY DEFAULT gen_random_uuid()"

Column = tuple[str, str]

# L'ordre compte : une table référencée par une clé étrangère doit venir avant
# celle qui la référence (seule `posts.author_id` → `users` pour l'instant).
TABLES: dict[str, tuple[Column, ...]] = {
    # Comptes du site : administrateurs et membres connectés avec Discord.
    "users": (
        ("discord_id", "varchar(20) NOT NULL UNIQUE"),
        ("display_name", "varchar(64) NOT NULL"),
        # Resynchronisés à chaque connexion depuis le profil Discord (cf. services/discord.py).
        ("avatar_url", "varchar(500)"),
        ("banner_url", "varchar(500)"),
        ("is_admin", "boolean NOT NULL DEFAULT false"),
        # true = inscription libre ; passer le défaut à false pour une
        # validation manuelle (point ouvert du DAT, cf. CLAUDE.md).
        ("is_approved", "boolean NOT NULL DEFAULT true"),
        ("locale", "varchar(2) NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr', 'en'))"),
        ("theme", "varchar(5) NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark'))"),
        ("terms_accepted_at", "timestamptz NOT NULL"),
        ("terms_version", "varchar(20) NOT NULL"),
        ("deletion_requested_at", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Comptes Riot du classement + cache de leurs stats SoloQ (mis à jour par le
    # backend, lu à l'affichage). Ajoutés par le bot Discord, depuis le site ou
    # directement en base : AUCUN compte du site n'est requis, d'où l'absence de
    # clé étrangère vers `users`. Une même personne peut avoir plusieurs comptes.
    "riot_accounts": (
        # Propriétaire (identifiant Discord), facultatif : regroupe les comptes
        # d'une même personne et les relie à `users.discord_id` s'il existe.
        ("discord_id", "varchar(20)"),
        # Nom affiché dans le classement ; à défaut, le nom du Riot ID.
        ("display_name", "varchar(64)"),
        # Provenance de l'ajout ; 'admin' = saisie directe en base ou en administration.
        (
            "source",
            "varchar(10) NOT NULL DEFAULT 'admin' CHECK (source IN ('bot', 'site', 'admin'))",
        ),
        ("puuid", "varchar(78) NOT NULL UNIQUE"),
        ("game_name", "varchar(16) NOT NULL"),
        ("tag_line", "varchar(5) NOT NULL"),
        ("platform", "varchar(8) NOT NULL DEFAULT 'euw1'"),
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        ("is_verified", "boolean NOT NULL DEFAULT false"),
        ("tier", "varchar(12) NOT NULL DEFAULT 'UNRANKED'"),
        ("division", "varchar(3)"),
        ("league_points", "integer NOT NULL DEFAULT 0"),
        ("wins", "integer NOT NULL DEFAULT 0"),
        ("losses", "integer NOT NULL DEFAULT 0"),
        ("streak", "smallint NOT NULL DEFAULT 0"),
        ("recent_champions", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        ("is_in_game", "boolean NOT NULL DEFAULT false"),
        ("refreshed_at", "timestamptz"),
        ("refresh_error", "varchar(255)"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Actualités ET événements (colonne `kind`). Brouillon = published_at NULL.
    "posts": (
        ("kind", "varchar(10) NOT NULL CHECK (kind IN ('news', 'event'))"),
        # Forme du contenu : article (texte) ou vidéo (lien intégré + texte d'accompagnement).
        ("format", "varchar(10) NOT NULL DEFAULT 'article' CHECK (format IN ('article', 'video'))"),
        ("slug", "varchar(160) NOT NULL UNIQUE"),
        ("title", "varchar(200) NOT NULL"),
        ("excerpt", "varchar(400)"),
        ("body", "text NOT NULL"),
        # Version anglaise facultative : NULL = on retombe sur le champ FR
        # correspondant à l'affichage (cf. lib/posts localizedPost côté frontend).
        ("title_en", "varchar(200)"),
        ("excerpt_en", "varchar(400)"),
        ("body_en", "text"),
        ("category", "varchar(60)"),
        ("cover_url", "varchar(500)"),
        # NULL = valable pour toutes les langues (interface bilingue seule).
        ("locale", "varchar(2)"),
        ("published_at", "timestamptz"),
        # Champs propres aux événements (NULL pour une actualité).
        ("starts_at", "timestamptz"),
        ("game", "varchar(60)"),
        (
            "registration_status",
            "varchar(10) CHECK (registration_status IN ('upcoming', 'open', 'closed'))",
        ),
        ("external_url", "varchar(500)"),
        # Lien de la vidéo (YouTube, Vimeo, Twitch, TikTok…) quand `format` = 'video'.
        ("video_url", "varchar(500)"),
        # Miniature résolue une fois à l'enregistrement (cf. services/video_meta.py) ;
        # NULL si le fournisseur ne fournit pas de vignette exploitable.
        ("video_thumbnail_url", "varchar(500)"),
        # Auteur = compte administrateur ayant créé le post. Compte supprimé (RGPD) :
        # le post est conservé, sans auteur affiché.
        ("author_id", "uuid REFERENCES users(id) ON DELETE SET NULL"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Partenaires : fiche simple (nom, logo, présentation, lien) + niveau de
    # partenariat, sans éditeur de mise en page.
    "partners": (
        ("name", "varchar(120) NOT NULL"),
        ("logo_url", "varchar(500)"),
        ("description", "varchar(500)"),
        # Version anglaise facultative : NULL = on retombe sur `description`.
        ("description_en", "varchar(500)"),
        ("url", "varchar(500)"),
        # Niveau de partenariat, du plus au moins visible ; liste à garder alignée
        # sur PARTNER_TIERS (app/models/partner.py, vérifié par un test).
        (
            "tier",
            (
                "varchar(10) NOT NULL DEFAULT 'supporter' "
                "CHECK (tier IN ('title', 'official', 'supporter'))"
            ),
        ),
        # Secteur d'activité, affiché sous le nom ; version anglaise facultative
        # (NULL = on retombe sur `category`).
        ("category", "varchar(60)"),
        ("category_en", "varchar(60)"),
        # Année de début du partenariat.
        ("since_year", "smallint"),
        # Ordre à l'intérieur d'un niveau (le plus petit d'abord).
        ("sort_order", "integer NOT NULL DEFAULT 0"),
        # false = masqué du site public, conservé en administration.
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Événements du staff : tournois, compétitions internes, concours, animations. Le
    # statut (à venir / en cours / terminé) n'est PAS stocké : il se calcule à la lecture
    # depuis `starts_at` / `ends_at` (cf. services/events.py). Brouillon = published_at NULL.
    "events": (
        ("slug", "varchar(160) NOT NULL UNIQUE"),
        # Liste alignée sur EVENT_TYPES (app/models/event.py, vérifié par un test).
        (
            "type",
            (
                "varchar(12) NOT NULL DEFAULT 'tournament' "
                "CHECK (type IN ('tournament', 'internal', 'contest', 'community'))"
            ),
        ),
        ("title", "varchar(200) NOT NULL"),
        # Versions anglaises facultatives : NULL = on retombe sur le champ FR.
        ("title_en", "varchar(200)"),
        ("summary", "varchar(400)"),
        ("summary_en", "varchar(400)"),
        # Présentation, règlement… (Markdown léger, comme les actualités).
        ("body", "text NOT NULL DEFAULT ''"),
        ("body_en", "text"),
        ("game", "varchar(60)"),
        ("location", "varchar(120)"),
        ("prize", "varchar(200)"),
        ("prize_en", "varchar(200)"),
        ("cover_url", "varchar(500)"),
        ("starts_at", "timestamptz NOT NULL"),
        # NULL = durée par défaut (cf. DEFAULT_DURATION_HOURS dans services/events.py).
        ("ends_at", "timestamptz"),
        ("is_cancelled", "boolean NOT NULL DEFAULT false"),
        # NULL = pas d'inscription (spectateurs, événement sur invitation…).
        (
            "registration_status",
            "varchar(10) CHECK (registration_status IN ('soon', 'open', 'closed'))",
        ),
        ("registration_url", "varchar(500)"),
        ("stream_url", "varchar(500)"),
        # Bracket hébergé ailleurs (Hexcore, Challonge, start.gg…), en complément ou à défaut
        # du bracket saisi ci-dessous.
        ("bracket_url", "varchar(500)"),
        ("published_at", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Phases d'un événement (poules, puis playoffs…) : chacune a son format.
    "event_stages": (
        ("event_id", "uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE"),
        ("sort_order", "smallint NOT NULL DEFAULT 1"),
        ("name", "varchar(80) NOT NULL"),
        ("name_en", "varchar(80)"),
        # Liste alignée sur STAGE_FORMATS (app/models/event.py, vérifié par un test).
        (
            "format",
            (
                "varchar(20) NOT NULL CHECK (format IN "
                "('single_elimination', 'double_elimination', 'round_robin'))"
            ),
        ),
    ),
    # Matchs d'une phase, repérés par des COORDONNÉES (bracket, poule, ronde, numéro), pas par
    # des liens : l'arbre se déduit du format (cf. services/brackets.py). Saisis dans
    # l'administration aujourd'hui ; un futur import (Challonge, start.gg…) écrira ici aussi.
    "event_matches": (
        ("stage_id", "uuid NOT NULL REFERENCES event_stages(id) ON DELETE CASCADE"),
        (
            "bracket",
            (
                "varchar(8) NOT NULL DEFAULT 'winners' "
                "CHECK (bracket IN ('winners', 'losers', 'final', 'group'))"
            ),
        ),
        # Poule (round_robin seulement), ex. « A ».
        ("group_name", "varchar(40)"),
        ("round_no", "smallint NOT NULL"),
        ("match_no", "smallint NOT NULL"),
        ("a_name", "varchar(80)"),
        ("b_name", "varchar(80)"),
        ("a_score", "smallint"),
        ("b_score", "smallint"),
        ("winner", "varchar(1) CHECK (winner IN ('a', 'b'))"),
        # Exempt : un seul adversaire, qualifié d'office (tableau à effectif non binaire).
        ("is_bye", "boolean NOT NULL DEFAULT false"),
    ),
    # Podium / classement final saisi à la main (concours, compétition interne…).
    "event_results": (
        ("event_id", "uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE"),
        ("place", "smallint NOT NULL"),
        # Fin d'une plage de places partagée (« 5 à 8 » pour les quarts de finale) ; NULL = place seule.
        ("place_to", "smallint"),
        ("name", "varchar(80) NOT NULL"),
        # Points, dotation, remarque… (texte libre).
        ("detail", "varchar(80)"),
    ),
    # Visuels de résultats (réalisés par le graphiste) et photos de l'événement.
    "event_images": (
        ("event_id", "uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE"),
        ("url", "varchar(500) NOT NULL"),
        ("caption", "varchar(200)"),
        ("sort_order", "integer NOT NULL DEFAULT 0"),
    ),
    # Roster des créateurs (fiche + badge « En direct » via Twitch EventSub).
    "creators": (
        ("handle", "varchar(60) NOT NULL"),
        ("avatar_url", "varchar(500)"),
        ("game", "varchar(60)"),
        ("twitch_login", "varchar(25) NOT NULL UNIQUE"),
        ("twitch_user_id", "varchar(20) UNIQUE"),
        ("twitch_sub_online_id", "varchar(64)"),
        ("twitch_sub_offline_id", "varchar(64)"),
        ("is_live", "boolean NOT NULL DEFAULT false"),
        ("description", "varchar(500)"),
        # Version anglaise facultative : NULL = on retombe sur `description`.
        ("description_en", "varchar(500)"),
        # Spécialité affichée sous le pseudo (« Streamer », « Vidéaste »…) ; version
        # anglaise facultative (NULL = on retombe sur `role`).
        ("role", "varchar(60)"),
        ("role_en", "varchar(60)"),
        # Autres réseaux : objet { réseau: adresse }, une seule adresse par réseau. Les
        # réseaux admis sont ceux de SOCIAL_NETWORKS (app/models/creator.py). Twitch n'y
        # figure pas : sa chaîne est `twitch_login`.
        ("socials", "jsonb NOT NULL DEFAULT '{}'::jsonb"),
        # Ordre dans le roster (le plus petit d'abord ; les créateurs en direct passent devant).
        ("sort_order", "integer NOT NULL DEFAULT 0"),
        # false = masqué du site public, conservé en administration.
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Candidatures du formulaire public de recrutement (aucun compte requis).
    "applications": (
        # Liste alignée sur APPLICATION_ROLES (app/models/application.py, vérifié par un
        # test). Une base créée avec l'ancienne liste (4 rôles) doit être recréée : la
        # contrainte d'une colonne existante n'est pas modifiée (cf. README).
        (
            "role_sought",
            (
                "varchar(20) NOT NULL CHECK (role_sought IN ('player', 'coach', 'analyst', "
                "'manager', 'staff', 'community_manager', 'creator', 'design_video', 'other'))"
            ),
        ),
        ("handle", "varchar(60) NOT NULL"),
        ("contact", "varchar(200) NOT NULL"),
        ("motivation", "text NOT NULL"),
        ("link", "varchar(500)"),
        (
            "status",
            "varchar(10) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected'))",
        ),
        ("admin_notes", "text"),
        ("consent_at", "timestamptz NOT NULL DEFAULT now()"),
        # Suppression automatique (défaut proposé : création + 12 mois),
        # renseignée par l'application pour rester un réglage isolé.
        ("purge_after", "timestamptz NOT NULL"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
}

# Index en plus des contraintes UNIQUE déjà créées avec les colonnes.
INDEXES: tuple[str, ...] = (
    "CREATE INDEX IF NOT EXISTS ix_posts_kind_published_at ON posts (kind, published_at DESC)",
    "CREATE INDEX IF NOT EXISTS ix_events_starts_at ON events (starts_at DESC)",
    "CREATE INDEX IF NOT EXISTS ix_event_stages_event_id ON event_stages (event_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_matches_stage_id ON event_matches (stage_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_results_event_id ON event_results (event_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_images_event_id ON event_images (event_id)",
    # « Mes comptes Riot » : retrouver les comptes d'un même propriétaire.
    "CREATE INDEX IF NOT EXISTS ix_riot_accounts_discord_id ON riot_accounts (discord_id)",
)

_IDENTIFIER = re.compile(r"[a-z][a-z0-9_]*")


def _create_table(name: str, columns: tuple[Column, ...]) -> str:
    lines = [PRIMARY_KEY, *(f"{column} {definition}" for column, definition in columns)]
    body = ",\n    ".join(lines)
    return f"CREATE TABLE IF NOT EXISTS {name} (\n    {body}\n)"


def build_statements(existing: Mapping[str, set[str]] | None = None) -> list[str]:
    """
    Fabrique les instructions SQL nécessaires pour compléter la base.

    `existing` associe chaque table déjà présente à l'ensemble de ses colonnes
    (vide ou None : base vierge). Pour chaque table du schéma :
    - absente : `CREATE TABLE IF NOT EXISTS` avec toutes ses colonnes ;
    - présente : `ALTER TABLE … ADD COLUMN IF NOT EXISTS` pour les seules
      colonnes manquantes.
    Toutes les instructions sont idempotentes (IF NOT EXISTS).

    Attention : ajouter plus tard une colonne NOT NULL sans valeur par défaut
    à une table déjà remplie échoue (PostgreSQL ne sait pas quoi mettre dans
    les lignes existantes) : prévoir alors un DEFAULT ou la rendre nullable.
    """
    existing = existing or {}
    statements: list[str] = []
    for name, columns in TABLES.items():
        if name not in existing:
            statements.append(_create_table(name, columns))
            continue
        for column, definition in columns:
            if column not in existing[name]:
                statements.append(
                    f"ALTER TABLE {name} ADD COLUMN IF NOT EXISTS {column} {definition}"
                )
    statements.extend(INDEXES)
    return statements


def obsolete_columns(existing: Mapping[str, set[str]]) -> dict[str, list[str]]:
    """
    Colonnes présentes en base mais plus décrites par le schéma (trace d'un
    ancien schéma). Elles ne sont jamais supprimées automatiquement ; on les
    signale, car une ancienne colonne NOT NULL peut bloquer des insertions.
    """
    result: dict[str, list[str]] = {}
    for name, columns in TABLES.items():
        known = {"id", *(column for column, _ in columns)}
        extra = sorted(existing.get(name, set()) - known)
        if extra:
            result[name] = extra
    return result


def is_valid_identifier(name: str) -> bool:
    """Vrai si `name` est un identifiant snake_case minuscule (convention du schéma)."""
    return _IDENTIFIER.fullmatch(name) is not None
