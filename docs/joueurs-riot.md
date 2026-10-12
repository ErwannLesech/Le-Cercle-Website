# Joueurs, équipes et classement SoloQ - synchronisation Riot

Cette brique alimente **deux pages** à partir des mêmes données :

- la **présentation des équipes** - une fiche par joueur (pseudo, poste, photo, pays,
  présentation FR/EN, réseaux), regroupée par équipe, avec le rang de son compte principal ;
- le **classement SoloQ** - une ligne par compte Riot enregistré (icône, Riot ID, palier,
  LP, victoires/défaites, série en cours, 5 derniers champions, badge « en jeu »).

Un **joueur** est une personne ; un **compte Riot** est un compte de jeu. Un joueur peut en
avoir plusieurs (il n'apparaît quand même qu'une fois sur la page Équipes), et un compte peut
n'appartenir à aucun joueur - c'est le cas des membres de la communauté qui participent
seulement au classement.

> Lot 1 : la page Classement (`/classement`) est livrée depuis le 2026-09-23 - podium
> d'équipes, recherche/filtres, tableau, 5 dernières games, badge « en jeu » et onglet
> « En ce moment » (partie en cours de tout le roster).

## Ce que le site lit, ce que le backend écrit

Le site **ne parle jamais à Riot**, ni au rendu d'une page, ni depuis le navigateur
(DAT §3.3). Il lit uniquement la base, remplie par une fonction de rafraîchissement unique
(`app/services/riot_refresh.py`). Les données affichées datent donc du dernier passage -
c'est assumé, et c'est ce qui permet au classement de s'afficher instantanément.

```
Riot API ──> riot_api.py ──> riot_refresh.py ──> base ──> API du site ──> pages
             (limiteur)      (une seule porte)
```

Trois déclencheurs, tous derrière la même file d'attente (`app/services/riot_queue.py`) :

| Déclencheur | Ce qu'il fait |
| --- | --- |
| Bouton « Actualiser » du site | `POST /api/ladder/{compte}/refresh` (un compte) ou `POST /api/ladder/refresh-all` (tout le classement) - dépose une demande et répond aussitôt |
| Tâche périodique du backend (ladder) | toutes les `RIOT_SYNC_INTERVAL_SECONDS` (300 s), si `RIOT_SYNC_ENABLED=true` (activé par défaut depuis le 2026-09-23) |
| Tâche périodique du backend (live) | toutes les `RIOT_LIVE_SYNC_INTERVAL_SECONDS` (120 s), si `RIOT_LIVE_SYNC_ENABLED=true` - alimente l'onglet « En ce moment » (scope `live`), cf. plus bas |
| Ligne de commande | `python -m app.cli.riot_sync sync …`, pour déclencher à la main ou depuis un cron |

Les deux tâches périodiques déposent leurs demandes dans la MÊME file
(`app/services/riot_queue.py`), avec le MÊME limiteur : elles ne doublent jamais le
débit réel vers Riot, seulement le temps d'attente de l'une devant l'autre.

La file n'exécute **qu'une demande à la fois** et fusionne les demandes identiques encore en
attente : cinquante visiteurs qui cliquent sur « Actualiser » pour le même compte, c'est une
seule synchronisation.

## Le limiteur de débit, et pourquoi c'est lent

Tout appel à Riot passe par `app/core/rate_limiter.py` - sans exception, quel que soit le
déclencheur. Il ne refuse pas les appels : il les **fait attendre**. Avec une clé de
développement (20 appels/s et **100 appels par 2 minutes**), une synchronisation complète
prend donc plusieurs minutes, et c'est normal.

Coût par compte, selon le périmètre demandé :

| Périmètre | Appels | Ce qu'il récupère |
| --- | --- | --- |
| `ranks` | 1 | rangs SoloQ **et** Flex (un seul appel renvoie les deux) |
| `live` | 1 | partie en cours |
| `ladder` (défaut) | 3 à 13 | rangs + partie en cours + parties SoloQ récentes |
| `profile` | 4 à 14 | identité (pseudo, icône, niveau) + rangs + historique toutes files |
| `full` | idem | tout, identité comprise même si elle est récente |

Les parties **déjà en base ne sont jamais retéléchargées**, et une partie jouée par plusieurs
de nos comptes n'est téléchargée qu'une fois : en rythme de croisière, un passage coûte
généralement 3 appels par compte. Comptez large au **premier** passage, quand tout
l'historique est à récupérer.

Deux garde-fous supplémentaires : un compte n'est pas rafraîchi deux fois en moins de
`RIOT_ACCOUNT_MIN_REFRESH_SECONDS` (300 s) - sauf demande forcée - et un verrou en mémoire
interdit deux rafraîchissements simultanés dans le processus.

⚠️ Le limiteur est **propre à chaque processus**. Lancer le script pendant que la tâche
périodique du backend tourne revient à doubler le débit réel vers Riot. Tant que la clé est
une clé de développement, faire l'un **ou** l'autre.

## Partie en cours, à l'échelle du roster (onglet « En ce moment »)

Décision développeur du 2026-09-23, à valider avec le client. Le scope `live` (1 appel
Spectator par compte, cf. tableau ci-dessus) tourne toutes les `RIOT_LIVE_SYNC_INTERVAL_SECONDS`
(120 s par défaut) sur TOUT le classement - pas seulement les joueurs de la structure - et
enregistre un instantané complet de chaque partie trouvée dans `riot_live_games` (les 10
participants : champion, équipe, sorts, rune clé ; les bans), en plus du cache déjà existant
sur `riot_accounts` (`is_in_game`, `live_*`).

**Dédoublonnage** : dès qu'une partie est trouvée pour un compte, tous nos AUTRES comptes qui
y participent (un 5 contre 5 interne, par exemple) sont marqués résolus pour ce passage sans
appel Spectator supplémentaire - reconnus par leur PUUID dans la réponse Riot déjà reçue.

**Budget (clé de développement, ~50 appels/min soutenus)** :

| Tâche | Comptes | Cadence | Coût |
| --- | --- | --- | --- |
| Ladder (défaut) | ~40 | 5 min | ~24 appels/min |
| Live (défaut) | ~40 | 2 min | ~20 appels/min |
| **Combiné** | | | **~44 appels/min (~88 % du budget)** |

C'est tendu : le bouton public, un ajout de compte en administration ou un `riot_sync` manuel
partagent la même file et peuvent attendre sensiblement plus longtemps pendant les pics. Avec
une clé de production, cette marge redevient large sans toucher au code (seulement aux
variables d'environnement). Combinaisons alternatives, pour ajuster si besoin :

| Ladder | Live | Combiné | Budget dev (~50/min) |
| --- | --- | --- | --- |
| 15 min, 40 comptes | désactivé | ~8/min | 16 % - large marge |
| 15 min, 40 comptes | 2 min, 40 comptes | ~28/min | 56 % - confortable |
| 15 min, 40 comptes | 1 min, ~20 comptes (structure seule) | ~28/min | 56 % - confortable |
| 5 min, 40 comptes | 1 min, 40 comptes | ~64/min | > 100 % - **impossible avec la clé de dev** |

**Ce qui n'est PAS possible, quel que soit le rythme** : Riot n'expose, pour une partie en
cours, AUCUN score en direct par son API publique - pas de kills, morts, assists, or, CS ni
objectifs (tours, dragons, nashor). Cette donnée n'existe que dans la Live Client Data API,
locale à la machine qui joue la partie : inutilisable pour un site tiers qui regarde les
parties des autres joueurs. L'onglet « En ce moment » le dit explicitement plutôt que de
laisser croire à une limitation du site.

**RGPD** : comme pour l'historique, seuls nos comptes sont identifiés dans l'instantané d'une
partie ; les neuf autres participants n'apparaissent que par leur champion, leur équipe et
leurs sorts - jamais leur pseudo ni leur PUUID.

Décision développeur du 2026-09-23 : la composition affichée par la page (`LiveTiles.tsx`) range
les 10 participants sur 5 rangées top/jungle/mid/bot/support. Riot ne renvoie le poste
d'AUCUN participant d'une partie en cours (contrairement à l'historique, où `team_position`
existe) : seuls nos propres comptes peuvent donc être placés à leur poste habituel (lu dans
`players.position`, jamais un appel Riot supplémentaire - cf.
`riot_accounts._attach_participant_identities`) ; les autres participants, adversaires compris,
remplissent les rangées restantes dans l'ordre renvoyé par Riot, sans garantie que ce soit
leur poste réel. Pas de nouvel appel Riot : uniquement une jointure sur des comptes déjà en
base.

## Seuil de sécurité du classement

Chaque compte au classement coûte des appels Riot (budget ci-dessus) et des lignes en base : un
afflux soudain (communauté qui s'emballe, abus du `/lier`) ne doit pas pouvoir saturer le quota
de la clé. Un seuil plafonne donc le nombre de comptes (`app/services/capacity.py`).

| Variable | Défaut | Effet |
|---|---|---|
| `LADDER_MAX_ACCOUNTS` | `100` | Nombre maximal de comptes Riot (visibles ou non). `0` = pas de seuil. |
| `LADDER_ALERT_PERCENT` | `80` | Part du seuil à partir de laquelle une alerte est envoyée. |

- **Atteint**, les liaisons en self-service (page Compte, `/lier`) sont refusées avec un message
  clair. L'administration n'est **jamais** bloquée (elle peut dépasser le seuil, et déclenche la
  même alerte) : les comptes déjà au classement ne sont pas touchés non plus.
- **Débloquer** : relever `LADDER_MAX_ACCOUNTS` dans le `.env`, puis redémarrer le backend
  (`docker compose up -d backend`). Penser au budget d'appels Riot avant de relever beaucoup :
  une clé de développement tient une centaine de comptes, pas plus.
- **Alerte** : un message du bot dans le salon de modération (`DISCORD_MODERATION_CHANNEL_ID`, le
  même que pour les actualités) qui mentionne les administrateurs principaux
  (`ADMIN_DISCORD_IDS`). Un message au franchissement du palier d'alerte, un autre quand le seuil
  est atteint, puis plus rien tant que le niveau ne redescend pas. Le palier annoncé est retenu en
  mémoire du processus : un redémarrage alors que le seuil est dépassé ré-annonce une fois.
  Sans salon configuré, l'alerte reste dans les logs (`docker compose logs backend | grep Classement`).
- Ce seuil s'ajoute au plafond par personne (`DISCORD_LADDER_MAX_ACCOUNTS_PER_PERSON`), il ne le
  remplace pas. Les fiches joueurs sans compte Riot (créées à l'inscription) n'y comptent pas :
  elles ne coûtent aucun appel Riot.

## Clé API

`RIOT_API_KEY` dans le `.env` (jamais en dur, jamais committée). Une clé de **développement**
expire **toutes les 24 heures** : il faut la régénérer sur <https://developer.riotgames.com>
et redémarrer le backend. Un `401`/`403` veut presque toujours dire « clé à renouveler » ;
la synchronisation s'arrête alors immédiatement au lieu d'insister compte par compte.

Décision développeur du 2026-09-23 : `RIOT_SYNC_ENABLED` et `RIOT_LIVE_SYNC_ENABLED` valent
désormais **true** par défaut (plutôt que d'attendre la clé de production) - la page
Classement affiche « synchronisé il y a Xmin », un signal qui n'a de sens que si quelque chose
tourne réellement, et un passage en échec (clé expirée) s'y voit directement plutôt que de
rester silencieux. À valider avec le client (budget détaillé plus haut).

## En pratique

Toutes les commandes se lancent depuis le dépôt :

```bash
# état de la configuration et du limiteur
docker compose exec backend python -m app.cli.riot_sync status

# ajouter un compte (résout le Riot ID auprès de Riot, puis synchronise)
docker compose exec backend python -m app.cli.riot_sync add "Pseudo#EUW" --player R-One --main

# tout rafraîchir, ou un seul compte
docker compose exec backend python -m app.cli.riot_sync sync --all
docker compose exec backend python -m app.cli.riot_sync sync --riot-id "Pseudo#EUW" --scope full --force

# lister ce qu'il y a en base
docker compose exec backend python -m app.cli.riot_sync list
```

Un cron du VPS peut appeler la même commande, par exemple toutes les 15 minutes :

```cron
*/15 * * * * cd /home/deploy/Le-Cercle-Website && docker compose exec -T backend python -m app.cli.riot_sync sync --all >> /var/log/le-cercle-riot.log 2>&1
```

C'est l'alternative à `RIOT_SYNC_ENABLED=true` (tâche interne au backend), pas un complément :
les deux à la fois doubleraient le débit vers Riot.

## API

Publique - aucun compte requis :

| Route | Rôle |
| --- | --- |
| `GET /api/teams` | équipes visibles et leur effectif, rangs compris |
| `GET /api/teams/{slug}` | une équipe |
| `GET /api/players` | tous les joueurs visibles (`?without_team=true` : le staff) |
| `GET /api/ladder` | le classement, trié palier → division → LP, 5 dernières games SoloQ comprises |
| `GET /api/ladder/teams` | podium d'équipes : points cumulés des comptes principaux classés (Master 0 LP = 0, négatif en dessous : Diamant I 10 LP = -90, cf. `team_points`) |
| `GET /api/ladder/live` | onglet « En ce moment » : comptes en partie et instantané de leur game |
| `GET /api/ladder/{compte}` | fiche d'un compte : rangs (SoloQ, Flex) et dernières parties |
| `POST /api/ladder/{compte}/refresh` | bouton « Actualiser » (un compte) : `202` + état de la file |
| `POST /api/ladder/refresh-all` | bouton « Actualiser » (tout le classement) : `202` + état de la file |
| `GET /api/ladder/sync` | avancement des synchronisations |

Administration (session administrateur) : `/api/admin/teams`, `/api/admin/players`,
`/api/admin/riot/accounts` (CRUD), `POST /api/admin/riot/sync`, `GET /api/admin/riot/status`.

Le bouton public est encadré à trois niveaux : plafond par adresse IP
(`RIOT_REFRESH_MAX_PER_IP_PER_HOUR`), fusion des demandes identiques, délai minimum par
compte. Il ne peut donc pas servir à épuiser le quota Riot.

## Images du jeu

Icônes de profil, vignettes de champions et emblèmes de rang **ne sont pas stockées** : la
base garde `profile_icon_id`, `champion_id` et `champion_name`, et les adresses sont
fabriquées à la lecture (`app/services/riot_assets.py`) depuis Data Dragon, le CDN public de
Riot - sans clé, donc hors quota. Si Riot change son arborescence, un seul fichier bouge.

## Données (à reporter dans `Mapping_BDD_Le_Cercle`)

- `teams` - slug, nom, jeu, division, devise FR/EN, logo, bandeau, présentation FR/EN,
  date de création, ordre, visibilité.
- `players` - équipe, pseudo, poste (10 valeurs), remplaçant, avatar, pays, présentation
  FR/EN, récit facultatif (phrase signature FR/EN, champions fétiches en jsonb, moment
  marquant FR/EN, arrivée au Cercle FR/EN), réseaux (jsonb), date d'arrivée, ordre,
  visibilité. **Aucune donnée d'état civil.**
- `team_milestones` - chronologie d'une équipe saisie par l'administration : date,
  nature, titre FR/EN, détail FR/EN, compétition, place (et plage de places), lien,
  ordre, visibilité (cf. `docs/equipes.md`).
- `riot_accounts` - joueur rattaché (facultatif), compte principal, PUUID, Riot ID,
  plateforme, icône, niveau, cache SoloQ (palier, division, LP, V/D, série, champions
  récents), partie en cours, horodatages et dernière erreur.
- `riot_ranks` - une ligne par compte et par file classée (SoloQ, Flex).
- `riot_matches` / `riot_match_players` - parties récentes et performance de **nos** comptes
  seulement : les neuf autres participants ne sont pas enregistrés (RGPD).
- `riot_live_games` - instantané (remplacé en bloc, jamais historisé) d'une partie en cours :
  les 10 participants (champion, équipe, sorts, rune clé - identité seulement pour nos
  comptes) et les bans. Alimente l'onglet « En ce moment ».
- `teams.color` - liseré de l'équipe (hex), affiché au classement et sur son podium (ajout au
  DAT, décision développeur du 2026-09-23).

## Décisions à valider avec le client

1. **Page Équipes** : elle ne figure pas telle quelle dans le DAT (§4.1.1), qui liste
   Accueil, Compte, Classement, Event, Partenaire, Créateur, Actualités, Recrutement. Le
   modèle `teams` / `players` est prêt côté backend ; reste à confirmer la page et sa place
   dans le menu.
2. **Fiche joueur** : poste, pays, présentation FR/EN, réseaux et date d'arrivée sont des
   ajouts au DAT, sur le même principe que les fiches Créateurs et Partenaires.
3. **Flex** enregistrée en base mais non affichée au classement (DAT §4.1.4 : SoloQ). Elle
   arrive dans le même appel Riot : l'afficher un jour ne coûtera aucune synchronisation
   supplémentaire.
4. **Bouton « Actualiser » ouvert aux visiteurs non connectés**, plafonné par adresse IP. À
   réserver aux membres connectés si le client préfère.
5. **Historique conservé au-delà des 10 dernières parties** : les parties déjà récupérées
   restent en base. Utile pour des statistiques plus tard ; à cadrer (durée de conservation)
   si le client veut le limiter.
6. **Synchronisation automatique activée par défaut** (ladder 5 min, live 2 min) plutôt que
   d'attendre la clé de production - budget détaillé plus haut, ~88 % du plafond d'une clé de
   développement. À reconsidérer si ça pose problème en pratique avant l'obtention de la clé.
7. **Partie en cours suivie sur tout le classement**, pas seulement les joueurs de la
   structure - cohérent avec le classement lui-même (ouvert à la communauté), mais consomme
   une part du budget pour des comptes hors structure.
8. **Absence de score en direct** : ce n'est pas un choix produit mais un plafond de l'API
   publique de Riot (cf. section dédiée plus haut) - à expliquer au client si la demande
   initiale (kills, objectifs en direct) revient.
