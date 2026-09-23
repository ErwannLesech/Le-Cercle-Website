# Joueurs, équipes et classement SoloQ — synchronisation Riot

Cette brique alimente **deux pages** à partir des mêmes données :

- la **présentation des équipes** — une fiche par joueur (pseudo, poste, photo, pays,
  présentation FR/EN, réseaux), regroupée par équipe, avec le rang de son compte principal ;
- le **classement SoloQ** — une ligne par compte Riot enregistré (icône, Riot ID, palier,
  LP, victoires/défaites, série en cours, 5 derniers champions, badge « en jeu »).

Un **joueur** est une personne ; un **compte Riot** est un compte de jeu. Un joueur peut en
avoir plusieurs (il n'apparaît quand même qu'une fois sur la page Équipes), et un compte peut
n'appartenir à aucun joueur — c'est le cas des membres de la communauté qui participent
seulement au classement.

> Lot 1, backend uniquement à ce stade : l'API est en place et testée, les pages du site
> restent à faire.

## Ce que le site lit, ce que le backend écrit

Le site **ne parle jamais à Riot**, ni au rendu d'une page, ni depuis le navigateur
(DAT §3.3). Il lit uniquement la base, remplie par une fonction de rafraîchissement unique
(`app/services/riot_refresh.py`). Les données affichées datent donc du dernier passage —
c'est assumé, et c'est ce qui permet au classement de s'afficher instantanément.

```
Riot API ──> riot_api.py ──> riot_refresh.py ──> base ──> API du site ──> pages
             (limiteur)      (une seule porte)
```

Trois déclencheurs, tous derrière la même file d'attente (`app/services/riot_queue.py`) :

| Déclencheur | Ce qu'il fait |
| --- | --- |
| Bouton « Actualiser » du site | `POST /api/ladder/{compte}/refresh` — dépose une demande et répond aussitôt |
| Tâche périodique du backend | toutes les `RIOT_SYNC_INTERVAL_SECONDS` (900 s), si `RIOT_SYNC_ENABLED=true` |
| Ligne de commande | `python -m app.cli.riot_sync sync …`, pour déclencher à la main ou depuis un cron |

La file n'exécute **qu'une demande à la fois** et fusionne les demandes identiques encore en
attente : cinquante visiteurs qui cliquent sur « Actualiser » pour le même compte, c'est une
seule synchronisation.

## Le limiteur de débit, et pourquoi c'est lent

Tout appel à Riot passe par `app/core/rate_limiter.py` — sans exception, quel que soit le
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
`RIOT_ACCOUNT_MIN_REFRESH_SECONDS` (300 s) — sauf demande forcée — et un verrou en mémoire
interdit deux rafraîchissements simultanés dans le processus.

⚠️ Le limiteur est **propre à chaque processus**. Lancer le script pendant que la tâche
périodique du backend tourne revient à doubler le débit réel vers Riot. Tant que la clé est
une clé de développement, faire l'un **ou** l'autre.

## Clé API

`RIOT_API_KEY` dans le `.env` (jamais en dur, jamais committée). Une clé de **développement**
expire **toutes les 24 heures** : il faut la régénérer sur <https://developer.riotgames.com>
et redémarrer le backend. Un `401`/`403` veut presque toujours dire « clé à renouveler » ;
la synchronisation s'arrête alors immédiatement au lieu d'insister compte par compte.

C'est pour cette raison que `RIOT_SYNC_ENABLED` vaut **false** par défaut : la tâche
périodique n'a d'intérêt qu'une fois la clé de production obtenue (demande en cours, cf. DAT
§4.1.4). En attendant, le bouton du site et le script suffisent.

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
*/15 * * * * cd /srv/le-cercle && docker compose exec -T backend python -m app.cli.riot_sync sync --all >> /var/log/le-cercle-riot.log 2>&1
```

C'est l'alternative à `RIOT_SYNC_ENABLED=true` (tâche interne au backend), pas un complément :
les deux à la fois doubleraient le débit vers Riot.

## API

Publique — aucun compte requis :

| Route | Rôle |
| --- | --- |
| `GET /api/teams` | équipes visibles et leur effectif, rangs compris |
| `GET /api/teams/{slug}` | une équipe |
| `GET /api/players` | tous les joueurs visibles (`?without_team=true` : le staff) |
| `GET /api/ladder` | le classement, trié palier → division → LP |
| `GET /api/ladder/{compte}` | fiche d'un compte : rangs (SoloQ, Flex) et dernières parties |
| `POST /api/ladder/{compte}/refresh` | bouton « Actualiser » : `202` + état de la file |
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
Riot — sans clé, donc hors quota. Si Riot change son arborescence, un seul fichier bouge.

## Données (à reporter dans `Mapping_BDD_Le_Cercle`)

- `teams` — slug, nom, jeu, division, devise FR/EN, logo, bandeau, présentation FR/EN,
  date de création, ordre, visibilité.
- `players` — équipe, pseudo, poste (10 valeurs), remplaçant, avatar, pays, présentation
  FR/EN, récit facultatif (phrase signature FR/EN, champions fétiches en jsonb, moment
  marquant FR/EN, arrivée au Cercle FR/EN), réseaux (jsonb), date d'arrivée, ordre,
  visibilité. **Aucune donnée d'état civil.**
- `team_milestones` — chronologie d'une équipe saisie par l'administration : date,
  nature, titre FR/EN, détail FR/EN, compétition, place (et plage de places), lien,
  ordre, visibilité (cf. `docs/equipes.md`).
- `riot_accounts` — joueur rattaché (facultatif), compte principal, PUUID, Riot ID,
  plateforme, icône, niveau, cache SoloQ (palier, division, LP, V/D, série, champions
  récents), partie en cours, horodatages et dernière erreur.
- `riot_ranks` — une ligne par compte et par file classée (SoloQ, Flex).
- `riot_matches` / `riot_match_players` — parties récentes et performance de **nos** comptes
  seulement : les neuf autres participants ne sont pas enregistrés (RGPD).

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
