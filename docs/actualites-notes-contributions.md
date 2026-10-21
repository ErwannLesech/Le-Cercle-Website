# Actualités : likes, origine et contributions de la communauté

Décision développeur du 2026-10-07, **à valider avec le client** (ajout au DAT §4.1.3, qui ne prévoit
ni notation ni auteurs externes). Tout est additif : les actualités existantes restent officielles et
publiées, sans migration de données.

## Ce qui a été ajouté

### 1. Likes

Les actualités ont d'abord été **notées de 1 à 5 étoiles**. Avec le peu d'engagement actuel, les
moyennes n'étaient pas représentatives : le site propose maintenant un simple **like**. Les étoiles
restent possibles à terme, la table n'a donc pas changé.

- **Un like est stocké comme une note de 5** dans `post_ratings` (index unique `(post_id, user_id)`,
  contrainte `score BETWEEN 1 AND 5` conservée). Aucune migration. Les anciennes notes de **4 et 5**
  comptent comme des likes (`LIKE_MIN_SCORE = 4`, `app/services/posts.py`) ; celles de 1 à 3 restent en
  base sans être affichées. Aimer remplace une ancienne note par un 5.
- **Un compte connecté = un like par actualité**, retirable. Un visiteur voit le nombre de likes et son
  bouton le mène à la connexion.
- **L'auteur n'aime pas sa propre actualité** (403, bouton grisé).
- Le geste est **en tête d'article** (un cœur vide qui se remplit au clic, suivi du nombre, aligné à
  droite de la ligne de la pastille d'origine) et rappelé **en fin d'article** dans un bloc d'invitation
  (« Cet article t'a plu ? », ancre `#like`) avec le libellé « J'aime ». Le texte des boutons reste en
  `--ink` dans tous les états et thèmes ; seul le cœur prend le rouge d'accent (l'état aimé du gros
  bouton n'ajoute qu'un lavis `--color-accent-red-soft`).
  Le clic est optimiste, avec un petit sursaut du cœur. Sur les cartes : `♡ 23` (rien à 0 like), le cœur n'étant plein que si le lecteur connecté a aimé
  (`liked_by_me` dans `GET /api/posts`, faux pour un visiteur).
- Tri **« Plus aimées »** : nombre de likes décroissant, puis les plus récentes.
- Anti-abus : `LIKE_MAX_PER_USER_PER_HOUR` (120) likes ou retraits par compte et par heure.
- Les likes sont supprimés avec le compte (`ON DELETE CASCADE`) ou avec l'actualité.
- **Revenir aux étoiles** : `post_ratings.score` porte déjà les notes ; il suffirait de remettre un
  sélecteur 1 à 5 côté front et une route `PUT .../rating` (l'historique git contient l'ancienne version,
  moyenne bayésienne comprise).

### 2. Origine : officielle / communauté

- `posts.source` (`official` | `community`). Pastille **« Officiel »** (sceau rouge) ou **« Communauté »**
  sur chaque carte et en tête d'article ; filtre **Toutes / Officielles / Communauté** sur la page
  Actualités, à côté du filtre de format et du tri.

### 3. Écrire une actualité (membres certifiés)

- **Qui** : un compte connecté dont la fiche joueur (même `discord_id`) est **« certifiée par Le Cercle »**
  (`players.is_approved`, case déjà cochable dans Administration → Joueurs). Aucune nouvelle notion de
  permission. Le droit est exposé à la session (`can_contribute`) et relu à chaque requête.
- **Où** : bouton « Écrire une actualité » et « Mes actualités » sur la page Actualités (visibles des seuls
  contributeurs) et sur la page Compte ; pages `/contribuer` (liste), `/contribuer/nouveau`, `/contribuer/:id`.
- **Cycle** : `draft` (privé) → `pending` (« à confirmer ») → `approved` (en ligne) ou `rejected`
  (renvoyée avec un motif). L'auteur modifie et supprime ses actualités à tout moment ; **modifier une
  actualité déjà en ligne la remet « à confirmer » et la retire du site** le temps de la relecture (la date de
  publication d'origine est conservée à la revalidation). Une actualité refusée garde son motif sous les yeux
  de l'auteur jusqu'au renvoi.
- L'auteur ne fixe ni la date ni l'adresse (slug) : c'est la modération qui publie.
- **Garde-fous** : `COMMUNITY_MAX_PENDING_PER_AUTHOR` (3) actualités en attente par auteur ;
  `COMMUNITY_MAX_UPLOADS_PER_HOUR` (20) imports d'image par compte (route dédiée `/api/community/media`,
  réservée aux contributeurs) ; les brouillons d'un contributeur ne sont **jamais** visibles de l'administration.

### 4. Modération (Administration → Actualités)

- Même permission **`posts`** que pour écrire les actualités officielles (administrateur, rédacteur).
- Onglet **« À confirmer (n) »**, en tête de liste ; bouton « Examiner » → l'éditeur affiche un encart
  **Publier / Refuser** (avec motif facultatif, 500 caractères). Un modérateur peut aussi corriger le texte.
- Validation et refus sont **journalisés** (rubrique Journal : action « Validation » / « Refus »).
- **Notification Discord** à chaque actualité qui entre dans la file (pas à chaque retouche), par le **même
  bot** que le recrutement, dans un salon à part :

  | Variable | Rôle |
  |---|---|
  | `DISCORD_MODERATION_CHANNEL_ID` | Salon où le bot publie. **Vide = pas de notification.** |
  | `DISCORD_MODERATION_ROLE_IDS` | Rôles à mentionner, identifiants séparés par des virgules (facultatif). |

  Le bot doit avoir le droit d'écrire dans ce salon (même mise en place que le recrutement :
  `docs/notifications-recrutement.md`). Le message cite titre, auteur, extrait et lien direct vers la
  modération (`SITE_URL`) ; il ne peut jamais mentionner `@everyone` ni un rôle autre que ceux configurés.

## API

| Route | Accès | Rôle |
|---|---|---|
| `GET /api/posts?format=&source=all\|official\|community&sort=recent\|top` | public | Liste (nombre de likes inclus) |
| `GET /api/posts/{slug}/like` | public | Nombre de likes, `liked`, `can_like` |
| `PUT` / `DELETE /api/posts/{slug}/like` | compte connecté | Aimer / retirer son like |
| `GET/POST /api/community/posts`, `GET/PUT/DELETE /api/community/posts/{id}` | fiche certifiée | Mes actualités (`submit` envoie à confirmer) |
| `POST /api/community/media` | fiche certifiée | Image de couverture |
| `GET /api/admin/posts?status=pending\|rejected\|…` | permission `posts` | Liste d'administration |
| `POST /api/admin/posts/{id}/approve` · `/reject` | permission `posts` | Modération |

## Données et RGPD

- Nouvelles colonnes de `posts` : `source`, `review_status`, `review_note`, `submitted_at`, `reviewed_at`,
  `reviewed_by` ; nouvelle table `post_ratings` (support des likes). Créées au démarrage (`DB_AUTO_INIT`), sans toucher aux données.
- Un like est une donnée personnelle (rattaché au compte) : les textes légaux le décrivent
  (`frontend/src/legal/documents.ts` : CGU §7 « Actualités, likes et contributions », confidentialité).
  Seul le nombre total est public ; le like individuel ne l'est jamais. Le passage des étoiles aux likes
  réduit la donnée collectée : `LEGAL_VERSION` / `TERMS_VERSION` ne sont pas changées, pour ne pas
  imposer une nouvelle acceptation à tous les comptes.
- Un article de la communauté est du contenu d'utilisateur : l'auteur en est responsable (CGU), la
  modération peut le refuser ou le retirer.

## Limites connues / suite possible

- Pas de signalement d'un article par les lecteurs ni de commentaires (hors périmètre demandé).
- Un contributeur n'est pas notifié (email/Discord) de la validation ou du refus : il le voit dans
  « Mes actualités ».
- Le tri « mieux notées » compte les notes de tous les temps (pas de fenêtre récente).
