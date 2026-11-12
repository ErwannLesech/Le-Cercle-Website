"""
Schéma de la base de données du Lot 1 - source de vérité côté code.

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
    # Équipes de la structure (LoL aujourd'hui, un autre jeu demain : colonne `game`).
    # Sert la page de présentation des équipes ; sans lien avec le classement SoloQ,
    # ouvert lui à toute la communauté.
    "teams": (
        ("slug", "varchar(80) NOT NULL UNIQUE"),
        ("name", "varchar(80) NOT NULL"),
        ("game", "varchar(60) NOT NULL DEFAULT 'League of Legends'"),
        # Division, ligue ou niveau (« LFL2 », « Académie »…), texte libre.
        ("division", "varchar(60)"),
        # Devise de l'équipe, affichée sous son nom (facultative).
        ("tagline", "varchar(120)"),
        ("tagline_en", "varchar(120)"),
        ("logo_url", "varchar(500)"),
        # Bandeau illustré de la fiche d'équipe (dessin, pas photo - cf. DA encre de chine).
        ("banner_url", "varchar(500)"),
        ("description", "varchar(500)"),
        # Version anglaise facultative : NULL = on retombe sur `description`.
        ("description_en", "varchar(500)"),
        # Couleur d'équipe (hex, « #8c1f28 ») : liseré de la ligne au classement et du
        # podium par équipe. NULL = pas encore renseignée, l'affichage retombe sur une
        # teinte neutre (ajout au DAT, décision développeur du 2026-09-23).
        ("color", "varchar(7)"),
        # Date de création de l'équipe, ouvre sa chronologie quand elle est connue.
        ("founded_on", "date"),
        ("sort_order", "integer NOT NULL DEFAULT 0"),
        # false = masquée du site public, conservée en administration.
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Joueurs et staff de la structure. Un joueur est une PERSONNE : ses comptes Riot
    # sont dans `riot_accounts` (un joueur peut en avoir plusieurs), ce qui évite de le
    # voir apparaître en double sur la page Équipes.
    # RGPD : aucune donnée d'état civil ici, seulement un pseudo public.
    "players": (
        # Les équipes de la personne sont dans `player_teams` (plusieurs possibles : un
        # manager peut suivre deux équipes). Aucune équipe = staff, joueur en pause ou
        # membre de la communauté.
        # Relie la fiche au compte du site s'il existe (`users.discord_id`), sans
        # clé étrangère : une fiche joueur existe sans compte.
        ("discord_id", "varchar(20)"),
        ("handle", "varchar(60) NOT NULL"),
        # Liste alignée sur PLAYER_POSITIONS (app/models/player.py, vérifié par un test).
        (
            "position",
            (
                "varchar(20) NOT NULL DEFAULT 'other' CHECK (position IN ('top', 'jungle', "
                "'mid', 'adc', 'support', 'fill', 'coach', 'manager', 'analyst', 'stylist', "
                "'community_manager', 'other'))"
            ),
        ),
        # true = remplaçant (le poste reste renseigné).
        ("is_substitute", "boolean NOT NULL DEFAULT false"),
        ("avatar_url", "varchar(500)"),
        # Code pays ISO 3166-1 alpha-2 en minuscules (« fr »), pour le drapeau.
        ("country", "varchar(2)"),
        ("description", "varchar(500)"),
        ("description_en", "varchar(500)"),
        # Récit de la fiche joueur, TOUT facultatif : la fiche s'affiche proprement
        # avec zéro de ces champs (cf. components/teams/PlayerPanel.tsx).
        # Phrase signature (« ce qui me représente »).
        ("quote", "varchar(200)"),
        ("quote_en", "varchar(200)"),
        # Champions fétiches saisis à la main : tableau de libellés (3 au plus, cf.
        # MAX_SIGNATURE_CHAMPIONS). Les vignettes sont fabriquées à la lecture depuis
        # Data Dragon, rien n'est stocké (cf. services/riot_assets.py).
        ("signature_champions", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        # Moment marquant en compétition.
        ("highlight", "varchar(300)"),
        ("highlight_en", "varchar(300)"),
        # Comment la personne est arrivée au Cercle (la date, elle, est `joined_on`).
        ("arrival", "varchar(300)"),
        ("arrival_en", "varchar(300)"),
        # Réseaux du joueur : objet { réseau: adresse }, réseaux admis =
        # PLAYER_SOCIAL_NETWORKS (app/models/player.py). Twitch y figure, contrairement
        # aux créateurs dont la chaîne est une colonne à part.
        ("socials", "jsonb NOT NULL DEFAULT '{}'::jsonb"),
        ("joined_on", "date"),
        ("sort_order", "integer NOT NULL DEFAULT 0"),
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        # Coché à la main en administration pour le staff global sans équipe (head coach,
        # manager général, recruteur…) : seuls CES joueurs sans équipe apparaissent dans la
        # section « sans équipe » de la page publique Équipes. Un joueur communauté créé par
        # le bot Discord du classement (sans équipe, cf. décision développeur du 2026-09-27,
        # docs/discord-classement.md) reste à false : géré en administration, jamais public
        # tant qu'un administrateur ne l'a pas explicitement coché ou rattaché à une équipe.
        ("is_global_staff", "boolean NOT NULL DEFAULT false"),
        # « Certifié par le Cercle » (décision développeur du 2026-09-29) : coché à la main en
        # administration pour distinguer les joueurs de la structure et de la communauté proche
        # de n'importe qui ayant lié un compte (bot, page Compte). Faux par défaut ; ne pas
        # confondre avec `users.is_approved` (validation d'un COMPTE du site).
        ("is_approved", "boolean NOT NULL DEFAULT false"),
        # Fiche verrouillée par la modération (décision développeur du 2026-10-09) : le récit est
        # effacé à la pose du verrou, la certification retirée, et la personne ne peut plus rien
        # modifier de sa fiche ni écrire d'actualité (page Compte, bot du classement). Posé et
        # levé par un administrateur seulement (jamais par le manager d'équipe).
        ("is_locked", "boolean NOT NULL DEFAULT false"),
        # Rôles d'administration de la PERSONNE (clés de ROLES dans app/core/permissions.py),
        # effectifs dès qu'elle se connecte au site avec ce Discord : la fiche est la seule
        # source des rôles (le compte du site n'est que son moyen de connexion, relié par
        # `discord_id`), donc on peut nommer un membre avant sa première connexion. Jamais
        # modifiable par le formulaire joueur (cf. PlayerIn), seulement par la page Permissions.
        ("admin_roles", "text[] NOT NULL DEFAULT '{}'"),
        # Administrateur nommé avant sa première connexion (page Permissions, décision
        # développeur du 2026-09-30) : devient `users.is_admin` à la création de son compte.
        ("admin_invited", "boolean NOT NULL DEFAULT false"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Équipes d'une personne (plusieurs possibles : un manager de deux équipes, un coach
    # partagé…). Remplace l'ancienne colonne `players.team_id` (cf. RETIRED_COLUMNS), dont les
    # valeurs sont recopiées ici à la première initialisation (cf. `backfill_statements`).
    # Une équipe supprimée emporte ses lignes, une fiche supprimée aussi.
    "player_teams": (
        ("player_id", "uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE"),
        ("team_id", "uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE"),
        # Position dans la liste saisie : la première équipe est l'équipe principale, celle
        # que le classement affiche quand il n'en montre qu'une.
        ("sort_order", "smallint NOT NULL DEFAULT 0"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Chronologie d'une équipe : création, mouvements de roster, résultats de
    # compétition, annonces. Saisie à la main par l'administration - aucun lien
    # automatique avec `events` : une équipe du Cercle n'est pas identifiable dans un
    # bracket saisi en texte libre (décision développeur du 2026-09-22).
    # Les jalons de type « result » alimentent À LA FOIS la frise et le palmarès :
    # une seule saisie, deux affichages.
    "team_milestones": (
        ("team_id", "uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE"),
        # Liste alignée sur MILESTONE_KINDS (app/models/player.py, vérifié par un test).
        (
            "kind",
            (
                "varchar(12) NOT NULL DEFAULT 'other' CHECK (kind IN ('founding', "
                "'roster', 'result', 'announcement', 'other'))"
            ),
        ),
        ("happened_on", "date NOT NULL"),
        ("title", "varchar(160) NOT NULL"),
        # Version anglaise facultative : NULL = on retombe sur le champ FR.
        ("title_en", "varchar(160)"),
        ("detail", "varchar(500)"),
        ("detail_en", "varchar(500)"),
        # Compétition concernée, en texte libre (« Coupe de France 2026 »).
        ("competition", "varchar(120)"),
        # Place obtenue (1, 2, 3…) ; NULL = jalon sans classement. `place_to` ferme une
        # plage partagée (« 5e à 8e »), comme `event_results`.
        ("place", "smallint"),
        ("place_to", "smallint"),
        ("url", "varchar(500)"),
        # Départage deux jalons du même jour (le plus grand en premier).
        ("sort_order", "integer NOT NULL DEFAULT 0"),
        ("is_visible", "boolean NOT NULL DEFAULT true"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Comptes Riot du classement + cache de leurs stats SoloQ (mis à jour par le
    # backend, lu à l'affichage). Ajoutés par le bot Discord, depuis le site ou
    # directement en base : AUCUN compte du site n'est requis, d'où l'absence de
    # clé étrangère vers `users`. Une même personne peut avoir plusieurs comptes.
    "riot_accounts": (
        # Propriétaire (identifiant Discord), facultatif : regroupe les comptes
        # d'une même personne et les relie à `users.discord_id` s'il existe.
        ("discord_id", "varchar(20)"),
        # Joueur de la structure à qui appartient ce compte ; NULL = compte de la
        # communauté, présent au classement mais sur aucune fiche joueur.
        ("player_id", "uuid REFERENCES players(id) ON DELETE SET NULL"),
        # Compte principal du joueur : celui affiché sur sa fiche (un seul par joueur).
        ("is_main", "boolean NOT NULL DEFAULT false"),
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
        # Icône de profil et niveau (summoner-v4) : l'adresse de l'image est fabriquée
        # à la lecture (cf. app/services/riot_assets.py), pas stockée.
        ("profile_icon_id", "integer"),
        ("summoner_level", "integer"),
        # Cache de la file SoloQ, recopié depuis `riot_ranks` : le classement se lit
        # alors en une seule table, sans jointure ni tri sur plusieurs files.
        ("tier", "varchar(12) NOT NULL DEFAULT 'UNRANKED'"),
        ("division", "varchar(3)"),
        ("league_points", "integer NOT NULL DEFAULT 0"),
        ("wins", "integer NOT NULL DEFAULT 0"),
        ("losses", "integer NOT NULL DEFAULT 0"),
        # Série en cours, calculée depuis l'historique : > 0 victoires, < 0 défaites.
        ("streak", "smallint NOT NULL DEFAULT 0"),
        # 5 derniers champions joués : [{ "id": 64, "name": "LeeSin", "games": 3 }, …].
        ("recent_champions", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        # 3 champions les plus maîtrisés (champion-mastery-v4) : [{ "id": 64, "points": 250000 }, …].
        ("top_champions", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        # Partie en cours (spectator-v5), renseignée seulement quand `is_in_game`.
        ("is_in_game", "boolean NOT NULL DEFAULT false"),
        ("live_game_id", "varchar(32)"),
        ("live_queue_id", "integer"),
        ("live_champion_id", "integer"),
        ("live_started_at", "timestamptz"),
        ("live_checked_at", "timestamptz"),
        # Horodatages par brique : ils portent le délai minimum entre deux appels.
        ("identity_refreshed_at", "timestamptz"),
        ("matches_refreshed_at", "timestamptz"),
        ("last_match_at", "timestamptz"),
        ("refreshed_at", "timestamptz"),
        ("refresh_error", "varchar(255)"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Rang par file classée (SoloQ ET Flex : l'appel Riot renvoie les deux pour le
    # même coût). Le classement du site n'affiche que la SoloQ ; le Flex est déjà
    # en base le jour où une fiche joueur veut l'afficher.
    "riot_ranks": (
        ("account_id", "uuid NOT NULL REFERENCES riot_accounts(id) ON DELETE CASCADE"),
        # Nom de file tel que Riot l'envoie ; files connues = RANKED_QUEUES
        # (app/models/riot.py). Pas de CHECK : une nouvelle file saisonnière ne doit
        # pas faire échouer une synchronisation.
        ("queue", "varchar(24) NOT NULL"),
        ("tier", "varchar(12) NOT NULL DEFAULT 'UNRANKED'"),
        ("division", "varchar(3)"),
        ("league_points", "integer NOT NULL DEFAULT 0"),
        ("wins", "integer NOT NULL DEFAULT 0"),
        ("losses", "integer NOT NULL DEFAULT 0"),
        # Série de victoires signalée par Riot (à ne pas confondre avec
        # `riot_accounts.streak`, calculée depuis l'historique).
        ("is_hot_streak", "boolean NOT NULL DEFAULT false"),
        # Compte signalé inactif par Riot (rang susceptible d'être retiré).
        ("is_inactive", "boolean NOT NULL DEFAULT false"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Parties récentes (match-v5). Une ligne par partie, quelle que soit la file :
    # le tri et le filtrage se font à la lecture (`queue_id`).
    "riot_matches": (
        # Identifiant Riot de la partie (« EUW1_7123456789 »).
        ("match_id", "varchar(24) NOT NULL UNIQUE"),
        ("platform", "varchar(8) NOT NULL DEFAULT 'euw1'"),
        ("queue_id", "integer NOT NULL DEFAULT 0"),
        ("game_mode", "varchar(24)"),
        ("game_version", "varchar(24)"),
        ("started_at", "timestamptz NOT NULL"),
        ("duration_seconds", "integer NOT NULL DEFAULT 0"),
        # Partie abandonnée avant la fin du décompte : ne compte ni en victoire ni
        # en défaite, et n'entre pas dans la série en cours.
        ("is_remake", "boolean NOT NULL DEFAULT false"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Performance d'UN de nos comptes dans une partie. Les neuf autres participants ne
    # sont pas enregistrés : le site n'affiche que nos joueurs, et on ne conserve pas les
    # données de joueurs tiers (RGPD). Deux de nos comptes dans la même partie = deux lignes.
    "riot_match_players": (
        ("match_id", "uuid NOT NULL REFERENCES riot_matches(id) ON DELETE CASCADE"),
        ("account_id", "uuid NOT NULL REFERENCES riot_accounts(id) ON DELETE CASCADE"),
        ("champion_id", "integer NOT NULL DEFAULT 0"),
        ("champion_name", "varchar(24)"),
        # TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY (vide hors Faille classique).
        ("team_position", "varchar(10)"),
        ("kills", "smallint NOT NULL DEFAULT 0"),
        ("deaths", "smallint NOT NULL DEFAULT 0"),
        ("assists", "smallint NOT NULL DEFAULT 0"),
        # Sbires et monstres tués.
        ("cs", "integer NOT NULL DEFAULT 0"),
        ("gold_earned", "integer NOT NULL DEFAULT 0"),
        ("damage_to_champions", "integer NOT NULL DEFAULT 0"),
        ("vision_score", "smallint NOT NULL DEFAULT 0"),
        # Équipe Riot : 100 (bleue) ou 200 (rouge).
        ("team_id", "smallint NOT NULL DEFAULT 0"),
        ("win", "boolean NOT NULL DEFAULT false"),
    ),
    # Partie EN COURS (spectator-v5), un instantané par `game_id` - remplacé en bloc à
    # chaque passage du suivi live, jamais historisé. Alimente les tuiles de l'onglet
    # « En ce moment » du classement. RGPD : pour les participants qui ne sont pas un de
    # nos comptes, seuls champion/équipe/sorts sont gardés (jamais un pseudo), cohérent
    # avec la position déjà prise pour l'historique (`riot_match_players`).
    "riot_live_games": (
        ("game_id", "varchar(32) NOT NULL UNIQUE"),
        ("platform", "varchar(8) NOT NULL DEFAULT 'euw1'"),
        ("queue_id", "integer"),
        ("started_at", "timestamptz"),
        # Bans des deux équipes, dans l'ordre Riot : [{ "team_id": 100, "champion_id": … }, …].
        ("bans", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        # Les 10 participants : [{ "team_id", "champion_id", "champion_name", "spell1_id",
        # "spell2_id", "keystone_id", "is_ours", "account_id" }, …] - jamais de pseudo pour
        # un participant qui n'est pas un de nos comptes.
        ("participants", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        ("checked_at", "timestamptz NOT NULL DEFAULT now()"),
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
        # Décision développeur du 2026-10-07, à valider avec le client : une actualité est
        # « officielle » (écrite par l'équipe, depuis l'administration) ou « communauté »
        # (écrite par un joueur certifié, depuis le site). Liste alignée sur POST_SOURCES
        # (app/models/post.py, vérifié par un test).
        (
            "source",
            "varchar(10) NOT NULL DEFAULT 'official' CHECK (source IN ('official', 'community'))",
        ),
        # Modération d'une actualité de la communauté : draft (privé, chez son auteur) →
        # pending (à confirmer) → approved (publiable) ou rejected (renvoyée avec un motif).
        # Les actualités officielles restent 'approved' : seule `published_at` les pilote.
        # Liste alignée sur REVIEW_STATUSES (app/models/post.py).
        (
            "review_status",
            (
                "varchar(10) NOT NULL DEFAULT 'approved' "
                "CHECK (review_status IN ('draft', 'pending', 'approved', 'rejected'))"
            ),
        ),
        # Motif d'un refus, montré à l'auteur.
        ("review_note", "varchar(500)"),
        ("submitted_at", "timestamptz"),
        ("reviewed_at", "timestamptz"),
        ("reviewed_by", "uuid REFERENCES users(id) ON DELETE SET NULL"),
        # Moment où le bot Discord a annoncé l'actualité (une seule annonce par actualité, même
        # remise en brouillon puis republiée). NULL = pas encore annoncée.
        ("announced_at", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Notes des actualités (1 à 5 étoiles), une par compte connecté et par actualité,
    # modifiable. Le site n'affiche plus que des likes : un like est une note de 5 (cf.
    # app/services/posts.py). Supprimée avec le compte (RGPD) ou avec l'actualité.
    "post_ratings": (
        ("post_id", "uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE"),
        ("user_id", "uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE"),
        ("score", "smallint NOT NULL CHECK (score BETWEEN 1 AND 5)"),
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
        # Règlement de la compétition : texte (Markdown léger) et/ou lien vers un document
        # externe (Google Doc, PDF…). Les deux sont facultatifs ; l'onglet « Règlement » de la
        # page n'existe que si l'un des deux est renseigné.
        ("rules", "text"),
        ("rules_en", "text"),
        ("rules_url", "varchar(500)"),
        # Règlement en document à télécharger (PDF envoyé depuis l'administration, `/media/….pdf`).
        ("rules_file_url", "varchar(500)"),
        # Mis en avant en premier à l'accueil et sur le bandeau des événements. Réglage de
        # l'administration ; l'effet cesse tout seul à la fin de l'événement (cf. services/events.py).
        ("is_featured", "boolean NOT NULL DEFAULT false"),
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
                "('single_elimination', 'double_elimination', 'round_robin', 'league', 'free'))"
            ),
        ),
        # Format libre : position (0 = première phase) du championnat dont cette phase alimente le
        # classement ; NULL = classement propre. Les phases sont réécrites ensemble à chaque
        # enregistrement, une position suffit (pas de clé étrangère).
        ("counts_toward", "smallint"),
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
        # Planning : date et heure prévues (NULL = pas encore planifié), format de la rencontre
        # (1, 3 ou 5 manches gagnantes au meilleur de) et statut particulier : « postponed »
        # (reporté, nouvelle date à venir) ou « forfeit » (forfait, vainqueur désigné).
        ("starts_at", "timestamptz"),
        ("best_of", "smallint CHECK (best_of IN (1, 3, 5))"),
        ("status", "varchar(10) CHECK (status IN ('postponed', 'forfeit'))"),
        # Points rapportés au classement par ce match (format libre) ; NULL = POINTS_PER_WIN au
        # vainqueur, 0 au perdant (cf. services/brackets.py).
        ("win_points", "smallint"),
        ("loss_points", "smallint"),
    ),
    # Participants d'une compétition qui ont besoin d'un visuel : une équipe EXTERNE (logo saisi
    # ici) ou une équipe du Cercle dont on veut un logo propre à l'événement. Les équipes
    # internes sont sinon reconnues par leur nom (`teams.name`, sans tenir compte de la casse),
    # sans aucune saisie : un match garde des noms en texte libre, jamais de lien vers `teams`.
    "event_participants": (
        ("event_id", "uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE"),
        ("name", "varchar(80) NOT NULL"),
        ("logo_url", "varchar(500)"),
        ("sort_order", "smallint NOT NULL DEFAULT 1"),
    ),
    # Classement d'une poule / d'un championnat saisi à la main (compétition rétroactive : on
    # ne retrace pas chaque match). Quand il existe, il remplace le classement calculé.
    "event_standings": (
        ("stage_id", "uuid NOT NULL REFERENCES event_stages(id) ON DELETE CASCADE"),
        ("group_name", "varchar(40) NOT NULL"),
        # Ordre d'affichage = rang.
        ("sort_order", "smallint NOT NULL DEFAULT 1"),
        ("name", "varchar(80) NOT NULL"),
        ("wins", "smallint NOT NULL DEFAULT 0"),
        ("losses", "smallint NOT NULL DEFAULT 0"),
    ),
    # Points d'une équipe au classement, ajustés à la main : les points d'une victoire ne suivent pas
    # toujours le nombre de manches (un 2-0 peut rapporter plus qu'un 2-1). Sans ligne ici, l'équipe
    # a les points calculés (POINTS_PER_WIN par victoire, cf. services/brackets.py) ; une ligne les
    # remplace. Valable pour un classement calculé comme pour un classement saisi à la main.
    "event_points": (
        ("stage_id", "uuid NOT NULL REFERENCES event_stages(id) ON DELETE CASCADE"),
        ("group_name", "varchar(40) NOT NULL"),
        ("name", "varchar(80) NOT NULL"),
        ("points", "smallint NOT NULL"),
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
    # Journal des actions de l'administration et des modifications faites par les joueurs
    # eux-mêmes (décision développeur du 2026-09-30, à valider avec le client) : sert à la
    # modération, lisible par les administrateurs seulement. Écriture seule (aucune route ne
    # modifie ni ne supprime une ligne), purge automatique passé `AUDIT_RETENTION_DAYS`,
    # anonymisation à la suppression d'un compte (cf. app/services/audit.py, docs/journal-audit.md).
    "audit_logs": (
        # SET NULL : la ligne survit à la suppression du compte, `actor_label` est alors anonymisé.
        ("actor_user_id", "uuid REFERENCES users (id) ON DELETE SET NULL"),
        # Pseudo copié au moment de l'action : reste lisible même si le compte change de nom.
        ("actor_label", "varchar(64) NOT NULL"),
        # admin, manager, team_manager, editor, player (joueur sur son propre compte), bot.
        ("actor_role", "varchar(30) NOT NULL"),
        # create, update, delete, link, unlink, roles, admin…
        ("action", "varchar(30) NOT NULL"),
        # team, player, riot_account, permissions, post, event, partner, creator…
        ("entity_type", "varchar(30) NOT NULL"),
        ("entity_id", "varchar(64)"),
        ("entity_label", "varchar(200)"),
        # {"champ": {"avant": …, "apres": …}} : seulement les champs modifiés.
        ("changes", "jsonb NOT NULL DEFAULT '{}'::jsonb"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # ------------------------------------------------------------------------------------------
    # Coaching payant (Lot 2, docs/coaching-cahier-des-charges.md section 6, docs/coaching.md).
    # Heures en timestamptz (UTC), montants en centimes entiers.
    # ------------------------------------------------------------------------------------------
    # Réglages : une seule ligne (index unique `ux_coaching_settings_singleton`), chaque
    # modification est journalisée dans `coaching_audit_log`.
    "coaching_settings": (
        # 1000 = 10 % de commission.
        (
            "commission_bps",
            "integer NOT NULL DEFAULT 1000 CHECK (commission_bps BETWEEN 0 AND 5000)",
        ),
        ("min_price_cents", "integer NOT NULL DEFAULT 1000 CHECK (min_price_cents >= 100)"),
        # NULL = pas de plafond.
        ("max_price_cents", "integer CHECK (max_price_cents IS NULL OR max_price_cents >= 100)"),
        ("booking_horizon_days", "integer NOT NULL DEFAULT 60 CHECK (booking_horizon_days >= 1)"),
        ("min_notice_hours", "integer NOT NULL DEFAULT 12 CHECK (min_notice_hours >= 0)"),
        ("refund_deadline_hours", "integer NOT NULL DEFAULT 24 CHECK (refund_deadline_hours >= 0)"),
        # Garde d'une réservation en attente de paiement (30 min = minimum de Stripe Checkout).
        ("hold_minutes", "integer NOT NULL DEFAULT 30 CHECK (hold_minutes >= 30)"),
        # Garde totale d'une réservation de mineur (accord et paiement du représentant légal).
        ("parent_hold_hours", "integer NOT NULL DEFAULT 48 CHECK (parent_hold_hours >= 1)"),
        (
            "max_upcoming_per_student",
            "integer NOT NULL DEFAULT 5 CHECK (max_upcoming_per_student >= 1)",
        ),
        ("updated_by", "uuid REFERENCES users (id) ON DELETE SET NULL"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Coachs : un compte du site au plus par coach. `discord_private`, `visio_url`, `siret` et
    # `stripe_account_id` ne sortent JAMAIS dans une réponse publique (cf. app/models/coaching.py).
    "coaches": (
        # RESTRICT : les séances (conservées 10 ans) gardent leur coach.
        ("user_id", "uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE RESTRICT"),
        ("slug", "varchar(80) NOT NULL UNIQUE"),
        (
            "status",
            (
                "varchar(10) NOT NULL DEFAULT 'draft' "
                "CHECK (status IN ('draft', 'pending', 'active', 'suspended'))"
            ),
        ),
        ("display_name", "varchar(64) NOT NULL"),
        ("tagline", "varchar(160)"),
        ("bio", "text"),
        # Postes (top, jungle, mid, adc, support), langues (codes ISO 639-1), spécialités libres.
        ("roles", "text[] NOT NULL DEFAULT '{}'"),
        ("languages", "text[] NOT NULL DEFAULT '{}'"),
        ("specialties", "text[] NOT NULL DEFAULT '{}'"),
        # Public visé (« Pour qui » : ranked, tournois amateurs…) et joueurs déjà accompagnés.
        ("audience", "text[] NOT NULL DEFAULT '{}'"),
        ("players_coached", "text[] NOT NULL DEFAULT '{}'"),
        # « Avant ta séance » : prérequis et préparation, affichés sur le profil et à la réservation.
        ("prerequisites", "varchar(600)"),
        # Liens publics : [{"kind": "website" | "instagram" | …, "url": "https://…"}].
        ("links", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        ("location", "varchar(80)"),
        # Fuseau IANA : la semaine type est lue dans ce fuseau (même heure locale toute l'année).
        ("timezone", "varchar(64) NOT NULL DEFAULT 'Europe/Paris'"),
        # Pause après chaque séance (minutes), bloquée avec elle (`bookings.blocked_until`).
        ("buffer_minutes", "integer NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 120)"),
        # Photo : celle du compte du site (`users.avatar_url`), pas de colonne propre.
        ("banner_url", "varchar(500)"),
        ("siret", "varchar(14)"),
        # Coordonnées données à l'élève APRÈS paiement seulement.
        ("discord_private", "varchar(64)"),
        ("visio_url", "varchar(500)"),
        # Badge « Membre du Cercle », posé par l'administration.
        ("member_badge", "boolean NOT NULL DEFAULT false"),
        # Compte connecté Stripe (Express, propriétés `controller`, cf. coaching_stripe.py).
        ("stripe_account_id", "varchar(64) UNIQUE"),
        ("charges_enabled", "boolean NOT NULL DEFAULT false"),
        ("payouts_enabled", "boolean NOT NULL DEFAULT false"),
        ("details_submitted", "boolean NOT NULL DEFAULT false"),
        # `requirements.currently_due` de Stripe : ce qu'il manque encore, affiché au coach.
        ("requirements_due", "jsonb NOT NULL DEFAULT '[]'::jsonb"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Parcours et références : modifier une référence remet sa vérification à zéro.
    "coach_references": (
        ("coach_id", "uuid NOT NULL REFERENCES coaches (id) ON DELETE CASCADE"),
        ("team_or_org", "varchar(120) NOT NULL"),
        ("role", "varchar(80)"),
        ("period", "varchar(60)"),
        ("result", "varchar(160)"),
        ("url", "varchar(500)"),
        ("verified_by", "uuid REFERENCES users (id) ON DELETE SET NULL"),
        ("verified_at", "timestamptz"),
        ("position", "integer NOT NULL DEFAULT 0"),
    ),
    "coach_method_steps": (
        ("coach_id", "uuid NOT NULL REFERENCES coaches (id) ON DELETE CASCADE"),
        ("position", "integer NOT NULL DEFAULT 0"),
        ("title", "varchar(80) NOT NULL"),
        ("body", "varchar(600)"),
    ),
    # Offres (plus de séries). Une offre réservée n'est jamais supprimée : elle est désactivée.
    "coach_offers": (
        ("coach_id", "uuid NOT NULL REFERENCES coaches (id) ON DELETE CASCADE"),
        ("title", "varchar(80) NOT NULL"),
        ("description", "varchar(600)"),
        (
            "duration_minutes",
            (
                "integer NOT NULL CHECK (duration_minutes BETWEEN 30 AND 480 "
                "AND duration_minutes % 30 = 0)"
            ),
        ),
        ("price_cents", "integer NOT NULL CHECK (price_cents > 0)"),
        (
            "session_type",
            (
                "varchar(16) NOT NULL DEFAULT 'individual' "
                "CHECK (session_type IN ('individual', 'duo', 'team', 'coach_training'))"
            ),
        ),
        (
            "max_participants",
            "integer NOT NULL DEFAULT 1 CHECK (max_participants BETWEEN 1 AND 10)",
        ),
        ("active", "boolean NOT NULL DEFAULT true"),
        ("position", "integer NOT NULL DEFAULT 0"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Agenda du coach, semaine par semaine : plages datées en heure LOCALE du coach.
    # `start_local` / `end_local` : minutes depuis minuit (multiples de 30, entre 06:00 et 24:00) -
    # un entier plutôt qu'un `time`, qui ne sait pas représenter 24:00 côté Python.
    # Remplace l'ancienne semaine type (`coach_weekly_slots`) et ses exceptions
    # (`coach_exceptions`), tables laissées en base et à supprimer à la main (docs/coaching.md).
    "coach_slots": (
        ("coach_id", "uuid NOT NULL REFERENCES coaches (id) ON DELETE CASCADE"),
        ("date_local", "date NOT NULL"),
        (
            "start_local",
            "smallint NOT NULL CHECK (start_local BETWEEN 360 AND 1410 AND start_local % 30 = 0)",
        ),
        (
            "end_local",
            "smallint NOT NULL CHECK (end_local BETWEEN 390 AND 1440 AND end_local % 30 = 0)",
        ),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Séances. Montants et taux COPIÉS à la réservation : un changement de prix ou de commission
    # ne touche jamais une séance existante. Conservation : 10 ans.
    "bookings": (
        ("coach_id", "uuid NOT NULL REFERENCES coaches (id) ON DELETE RESTRICT"),
        ("offer_id", "uuid NOT NULL REFERENCES coach_offers (id) ON DELETE RESTRICT"),
        ("student_id", "uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT"),
        (
            "payer_kind",
            "varchar(7) NOT NULL DEFAULT 'student' CHECK (payer_kind IN ('student', 'parent'))",
        ),
        ("starts_at", "timestamptz NOT NULL"),
        ("ends_at", "timestamptz NOT NULL"),
        # Fin de la séance + pause du coach : le créneau est bloqué jusque-là.
        ("blocked_until", "timestamptz NOT NULL"),
        (
            "status",
            (
                "varchar(20) NOT NULL DEFAULT 'pending_payment' CHECK (status IN ("
                "'pending_payment', 'pending_parent', 'confirmed', 'completed', 'no_show_student', "
                "'no_show_coach', 'cancelled_student', 'cancelled_coach', 'cancelled_admin', "
                "'expired'))"
            ),
        ),
        ("hold_expires_at", "timestamptz"),
        ("price_cents", "integer NOT NULL CHECK (price_cents > 0)"),
        ("commission_bps", "integer NOT NULL"),
        ("commission_cents", "integer NOT NULL"),
        ("coach_net_cents", "integer NOT NULL"),
        ("student_note", "varchar(1000)"),
        # Début - délai de remboursement, figé à la réservation.
        ("refundable_until", "timestamptz NOT NULL"),
        ("checkout_session_id", "varchar(255)"),
        # Numéro de la session Checkout en cours (clé d'idempotence `booking-<id>-checkout-<n>`).
        ("checkout_attempts", "integer NOT NULL DEFAULT 0"),
        # Cases cochées : version des textes et horodatage (preuves en cas de litige).
        ("accepted_terms_version", "varchar(20) NOT NULL"),
        ("accepted_at", "timestamptz NOT NULL"),
        ("lol_account_declared", "boolean NOT NULL DEFAULT false"),
        ("no_account_sharing_ack", "boolean NOT NULL DEFAULT false"),
        ("withdrawal_ack", "boolean NOT NULL DEFAULT false"),
        ("non_refundable_ack", "boolean NOT NULL DEFAULT false"),
        (
            "cancelled_by",
            "varchar(7) CHECK (cancelled_by IN ('student', 'coach', 'admin', 'system'))",
        ),
        ("cancel_reason", "varchar(500)"),
        ("cancelled_at", "timestamptz"),
        ("confirmed_at", "timestamptz"),
        # Clôture par le coach (ou l'administration) et compte rendu lisible par l'élève.
        ("closed_at", "timestamptz"),
        ("coach_report", "text"),
        # L'élève signale l'absence du coach ; l'administration valide (`no_show_coach`).
        ("no_show_reported_at", "timestamptz"),
        # Rappels Discord déjà envoyés (jamais deux fois).
        ("reminder_24h_sent_at", "timestamptz"),
        ("reminder_1h_sent_at", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Duo et équipe : un payeur (l'élève de la séance), les autres par pseudo.
    "booking_participants": (
        ("booking_id", "uuid NOT NULL REFERENCES bookings (id) ON DELETE CASCADE"),
        ("user_id", "uuid REFERENCES users (id) ON DELETE SET NULL"),
        ("display_name", "varchar(64) NOT NULL"),
    ),
    # Date de naissance : sert UNIQUEMENT au calcul de l'âge, jamais exposée (ni au coach).
    "student_profiles": (
        ("user_id", "uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE"),
        ("birth_date", "date NOT NULL"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Demandes au représentant légal d'un mineur (une par séance). Seul le hachage SHA-256 du
    # jeton (32 octets aléatoires) est stocké. Accord donné : valable 12 mois pour le compte.
    "parental_consents": (
        ("student_id", "uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE"),
        ("booking_id", "uuid REFERENCES bookings (id) ON DELETE SET NULL"),
        ("parent_email", "varchar(254) NOT NULL"),
        ("token_hash", "char(64) NOT NULL UNIQUE"),
        ("expires_at", "timestamptz NOT NULL"),
        ("accepted_at", "timestamptz"),
        ("accepted_ip_hash", "char(64)"),
        ("terms_version", "varchar(20)"),
        ("valid_until", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Paiements Stripe (un par séance payée), sur le compte connecté du coach.
    "payments": (
        ("booking_id", "uuid NOT NULL UNIQUE REFERENCES bookings (id) ON DELETE RESTRICT"),
        ("stripe_account_id", "varchar(64) NOT NULL"),
        ("checkout_session_id", "varchar(255)"),
        ("payment_intent_id", "varchar(255) UNIQUE"),
        ("charge_id", "varchar(255)"),
        ("application_fee_id", "varchar(255)"),
        ("amount_cents", "integer NOT NULL"),
        ("commission_cents", "integer NOT NULL"),
        ("amount_refunded_cents", "integer NOT NULL DEFAULT 0"),
        (
            "status",
            (
                "varchar(20) NOT NULL DEFAULT 'succeeded' CHECK (status IN ('succeeded', "
                "'partially_refunded', 'refunded', 'disputed'))"
            ),
        ),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    "refunds": (
        ("payment_id", "uuid NOT NULL REFERENCES payments (id) ON DELETE RESTRICT"),
        ("stripe_refund_id", "varchar(255) UNIQUE"),
        ("amount_cents", "integer NOT NULL CHECK (amount_cents > 0)"),
        ("commission_refunded_cents", "integer NOT NULL DEFAULT 0"),
        ("reason", "varchar(500) NOT NULL"),
        (
            "initiated_by",
            "varchar(7) NOT NULL CHECK (initiated_by IN ('student', 'coach', 'admin', 'system'))",
        ),
        (
            "status",
            (
                "varchar(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', "
                "'failed', 'canceled'))"
            ),
        ),
        ("failure_message", "varchar(300)"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    "disputes": (
        ("payment_id", "uuid REFERENCES payments (id) ON DELETE RESTRICT"),
        ("stripe_account_id", "varchar(64)"),
        ("stripe_dispute_id", "varchar(255) NOT NULL UNIQUE"),
        ("charge_id", "varchar(255)"),
        ("amount_cents", "integer NOT NULL DEFAULT 0"),
        ("reason", "varchar(60)"),
        ("status", "varchar(40) NOT NULL"),
        ("evidence_due_by", "timestamptz"),
        ("created_at", "timestamptz NOT NULL DEFAULT now()"),
        ("updated_at", "timestamptz NOT NULL DEFAULT now()"),
    ),
    # Événements Stripe déjà reçus (idempotence du webhook). Purge après 12 mois.
    "stripe_events": (
        ("stripe_event_id", "varchar(255) NOT NULL UNIQUE"),
        ("type", "varchar(80) NOT NULL"),
        ("account", "varchar(64)"),
        ("received_at", "timestamptz NOT NULL DEFAULT now()"),
        ("processed_at", "timestamptz"),
    ),
    # Journal du coaching : toute action d'administration et tout remboursement. Conservé avec
    # les paiements (aucune purge automatique), distinct de `audit_logs` (modération, 12 mois).
    "coaching_audit_log": (
        ("actor_id", "uuid REFERENCES users (id) ON DELETE SET NULL"),
        ("actor_label", "varchar(64) NOT NULL"),
        ("action", "varchar(40) NOT NULL"),
        ("entity", "varchar(30) NOT NULL"),
        ("entity_id", "varchar(64)"),
        ("before", "jsonb"),
        ("after", "jsonb"),
        ("at", "timestamptz NOT NULL DEFAULT now()"),
    ),
}

# Index en plus des contraintes UNIQUE déjà créées avec les colonnes.
INDEXES: tuple[str, ...] = (
    "CREATE INDEX IF NOT EXISTS ix_posts_kind_published_at ON posts (kind, published_at DESC)",
    "CREATE UNIQUE INDEX IF NOT EXISTS ux_post_ratings_post_user ON post_ratings (post_id, user_id)",
    "CREATE INDEX IF NOT EXISTS ix_post_ratings_user ON post_ratings (user_id)",
    "CREATE INDEX IF NOT EXISTS ix_posts_author_id ON posts (author_id)",
    "CREATE INDEX IF NOT EXISTS ix_events_starts_at ON events (starts_at DESC)",
    "CREATE INDEX IF NOT EXISTS ix_event_stages_event_id ON event_stages (event_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_matches_stage_id ON event_matches (stage_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_standings_stage_id ON event_standings (stage_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_points_stage_id ON event_points (stage_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_participants_event_id ON event_participants (event_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_matches_starts_at ON event_matches (starts_at)",
    "CREATE INDEX IF NOT EXISTS ix_event_results_event_id ON event_results (event_id)",
    "CREATE INDEX IF NOT EXISTS ix_event_images_event_id ON event_images (event_id)",
    # « Mes comptes Riot » : retrouver les comptes d'un même propriétaire.
    "CREATE INDEX IF NOT EXISTS ix_riot_accounts_discord_id ON riot_accounts (discord_id)",
    "CREATE UNIQUE INDEX IF NOT EXISTS ux_player_teams ON player_teams (player_id, team_id)",
    "CREATE INDEX IF NOT EXISTS ix_player_teams_team ON player_teams (team_id)",
    "CREATE INDEX IF NOT EXISTS ix_team_milestones_team ON team_milestones (team_id)",
    "CREATE INDEX IF NOT EXISTS ix_riot_accounts_player_id ON riot_accounts (player_id)",
    # Un seul rang par compte et par file : la synchronisation écrase la ligne existante
    # (ON CONFLICT), elle n'en empile pas.
    (
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_riot_ranks_account_queue "
        "ON riot_ranks (account_id, queue)"
    ),
    "CREATE INDEX IF NOT EXISTS ix_riot_matches_started_at ON riot_matches (started_at DESC)",
    # Un compte n'a qu'une ligne par partie (idem, écrasée à chaque synchronisation).
    (
        "CREATE UNIQUE INDEX IF NOT EXISTS ux_riot_match_players "
        "ON riot_match_players (match_id, account_id)"
    ),
    "CREATE INDEX IF NOT EXISTS ix_riot_match_players_account ON riot_match_players (account_id)",
    "CREATE INDEX IF NOT EXISTS ix_audit_logs_created_at ON audit_logs (created_at DESC)",
    # Coaching.
    "CREATE UNIQUE INDEX IF NOT EXISTS ux_coaching_settings_singleton ON coaching_settings ((true))",
    "CREATE INDEX IF NOT EXISTS ix_coach_offers_coach ON coach_offers (coach_id)",
    "CREATE INDEX IF NOT EXISTS ix_coach_slots_coach_date ON coach_slots (coach_id, date_local)",
    "CREATE INDEX IF NOT EXISTS ix_coach_references_coach ON coach_references (coach_id)",
    "CREATE INDEX IF NOT EXISTS ix_coach_method_steps_coach ON coach_method_steps (coach_id)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_coach_starts ON bookings (coach_id, starts_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_student_starts ON bookings (student_id, starts_at)",
    "CREATE INDEX IF NOT EXISTS ix_bookings_status ON bookings (status)",
    "CREATE INDEX IF NOT EXISTS ix_booking_participants_booking ON booking_participants (booking_id)",
    "CREATE INDEX IF NOT EXISTS ix_parental_consents_student ON parental_consents (student_id)",
    "CREATE INDEX IF NOT EXISTS ix_refunds_payment ON refunds (payment_id)",
    "CREATE INDEX IF NOT EXISTS ix_disputes_payment ON disputes (payment_id)",
    "CREATE INDEX IF NOT EXISTS ix_stripe_events_received ON stripe_events (received_at)",
    "CREATE INDEX IF NOT EXISTS ix_coaching_audit_log_at ON coaching_audit_log (at DESC)",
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


POSITION_LENGTH = 20


def check_statements(table: str, column: str, constraint: tuple[str, str] | None) -> list[str]:
    """
    Remplace la contrainte `CHECK (column IN (...))` d'une colonne existante quand une valeur du
    schéma lui manque (une colonne existante n'est jamais modifiée par `build_statements`). Rien
    à faire sur une base à jour.

    `constraint` : (nom, définition `pg_get_constraintdef`) de la contrainte actuelle, ou None
    (table absente ou sans contrainte : la table neuve a déjà la bonne).
    """
    if constraint is None:
        return []
    name, current = constraint
    wanted = re.search(rf"CHECK \(({column} IN \([^)]*\))\)", dict(TABLES[table])[column])
    assert wanted is not None
    if set(re.findall(r"'(\w+)'", wanted.group(1))) <= set(re.findall(r"'(\w+)'", current)):
        return []
    return [
        f'ALTER TABLE {table} DROP CONSTRAINT "{name}"',
        f"ALTER TABLE {table} ADD CONSTRAINT {table}_{column}_check CHECK ({wanted.group(1)})",
    ]


def position_statements(constraint: tuple[str, str] | None, max_length: int | None) -> list[str]:
    """
    Met la colonne `players.position` en phase avec le schéma. Ajouter un poste change sa longueur
    (`community_manager` dépasse l'ancienne limite de 12) et sa contrainte `CHECK` : l'une est
    élargie, l'autre remplacée (`check_statements`).

    `max_length` : longueur actuelle de la colonne, ou None si la table n'existe pas.
    """
    statements: list[str] = []
    if max_length is not None and max_length < POSITION_LENGTH:
        statements.append(
            f"ALTER TABLE players ALTER COLUMN position TYPE varchar({POSITION_LENGTH})"
        )
    return [*statements, *check_statements("players", "position", constraint)]


def backfill_statements(existing: Mapping[str, set[str]] | None = None) -> list[str]:
    """
    Reprise des données quand un changement de schéma déplace une information. À appeler avec
    les colonnes présentes AVANT `build_statements`.

    `player_teams` : les équipes tenues jusqu'ici par `players.team_id` y sont recopiées, une
    seule fois (à la création de la table). Rejouer l'instruction à chaque démarrage
    ressusciterait une équipe retirée depuis, la colonne n'étant plus mise à jour.

    `posts.announced_at` : les actualités déjà publiées avant l'annonce Discord sont marquées
    comme annoncées, une seule fois (à la création de la colonne), sinon le premier démarrage
    republierait tout l'historique dans le salon.
    """
    existing = existing or {}
    statements: list[str] = []
    if "player_teams" not in existing and "team_id" in existing.get("players", set()):
        statements.append(
            "INSERT INTO player_teams (player_id, team_id) "
            "SELECT id, team_id FROM players WHERE team_id IS NOT NULL "
            "ON CONFLICT (player_id, team_id) DO NOTHING"
        )
    if "posts" in existing and "announced_at" not in existing["posts"]:
        statements.append("UPDATE posts SET announced_at = now() WHERE published_at IS NOT NULL")
    return statements


# Colonnes sorties du schéma mais laissées en base (jamais supprimées automatiquement, cf. en-tête) :
# `obsolete_columns` ne les signale pas. Sans danger, nullables ; `ALTER TABLE players DROP COLUMN
# team_id` les retire à la main une fois la mise en production validée. Idem pour
# `event_standings` (ALTER TABLE event_standings DROP COLUMN played, DROP COLUMN draws, ...) :
# les colonnes retirées ont un DEFAULT 0, elles ne bloquent aucune insertion.
RETIRED_COLUMNS: dict[str, frozenset[str]] = {
    "players": frozenset({"team_id"}),
    "event_standings": frozenset({"played", "draws", "score_for", "score_against", "points"}),
    # Photo du coach : désormais celle de son compte du site (ALTER TABLE coaches DROP COLUMN
    # photo_url une fois la mise en production validée).
    "coaches": frozenset({"photo_url"}),
}


def obsolete_columns(existing: Mapping[str, set[str]]) -> dict[str, list[str]]:
    """
    Colonnes présentes en base mais plus décrites par le schéma (trace d'un
    ancien schéma). Elles ne sont jamais supprimées automatiquement ; on les
    signale, car une ancienne colonne NOT NULL peut bloquer des insertions.
    Les colonnes volontairement retirées (`RETIRED_COLUMNS`) ne sont pas signalées.
    """
    result: dict[str, list[str]] = {}
    for name, columns in TABLES.items():
        known = {"id", *(column for column, _ in columns), *RETIRED_COLUMNS.get(name, ())}
        extra = sorted(existing.get(name, set()) - known)
        if extra:
            result[name] = extra
    return result


def is_valid_identifier(name: str) -> bool:
    """Vrai si `name` est un identifiant snake_case minuscule (convention du schéma)."""
    return _IDENTIFIER.fullmatch(name) is not None
