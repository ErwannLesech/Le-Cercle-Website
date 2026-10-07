# Actualités : notes, origine et contributions de la communauté

Décision développeur du 2026-10-07, **à valider avec le client** (ajout au DAT §4.1.3, qui ne prévoit
ni notation ni auteurs externes). Tout est additif : les actualités existantes restent officielles et
publiées, sans migration de données.

## Ce qui a été ajouté

### 1. Notes de 1 à 5 étoiles

- Choix **étoiles plutôt que likes** : elles permettent de nuancer et de trier par « mieux notées »
  (un like ne dit que « oui »). Sur chaque carte : `★ 4,6 · 23 avis` ou « Pas encore noté ».
- **Un compte connecté = une note par actualité**, modifiable, retirable (`post_ratings`, index unique
  `(post_id, user_id)`). Un visiteur voit les notes mais est invité à se connecter pour noter.
- **L'auteur ne note pas sa propre actualité** (403).
- Le geste est en **fin d'article** (« Ton avis ») : au survol ou au focus clavier les étoiles se
  remplissent jusqu'à celle visée, un clic enregistre ; la moyenne est aussi rappelée en tête d'article.
- Tri **« Mieux notées »** : moyenne **bayésienne** (`BAYES_PRIOR = 3` votes fictifs à la moyenne générale,
  `app/services/posts.py`) pour qu'un 5 ★ unique ne devance pas une 4,8 ★ sur quarante votes.
- Anti-abus : `RATING_MAX_PER_USER_PER_HOUR` (120) modifications de notes par compte et par heure.
- Les notes sont supprimées avec le compte (`ON DELETE CASCADE`) ou avec l'actualité.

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
| `GET /api/posts?format=&source=all\|official\|community&sort=recent\|top` | public | Liste (note moyenne et nombre de votes inclus) |
| `GET /api/posts/{slug}/rating` | public | Moyenne, votes, ma note, `can_rate` |
| `PUT` / `DELETE /api/posts/{slug}/rating` | compte connecté | Noter (1–5) / retirer sa note |
| `GET/POST /api/community/posts`, `GET/PUT/DELETE /api/community/posts/{id}` | fiche certifiée | Mes actualités (`submit` envoie à confirmer) |
| `POST /api/community/media` | fiche certifiée | Image de couverture |
| `GET /api/admin/posts?status=pending\|rejected\|…` | permission `posts` | Liste d'administration |
| `POST /api/admin/posts/{id}/approve` · `/reject` | permission `posts` | Modération |

## Données et RGPD

- Nouvelles colonnes de `posts` : `source`, `review_status`, `review_note`, `submitted_at`, `reviewed_at`,
  `reviewed_by` ; nouvelle table `post_ratings`. Créées au démarrage (`DB_AUTO_INIT`), sans toucher aux données.
- Une note est une donnée personnelle (rattachée au compte) : les textes légaux sont mis à jour
  (`frontend/src/legal/documents.ts` : CGU §7 « Actualités, notes et contributions », confidentialité,
  journal de modération) et `LEGAL_VERSION` / `TERMS_VERSION` passent à `2026-10-07`. Seule la moyenne est
  publique ; la note individuelle ne l'est jamais.
- Un article de la communauté est du contenu d'utilisateur : l'auteur en est responsable (CGU), la
  modération peut le refuser ou le retirer.

## Limites connues / suite possible

- Pas de signalement d'un article par les lecteurs ni de commentaires (hors périmètre demandé).
- Un contributeur n'est pas notifié (email/Discord) de la validation ou du refus : il le voit dans
  « Mes actualités ».
- Le tri « mieux notées » compte les notes de tous les temps (pas de fenêtre récente).
