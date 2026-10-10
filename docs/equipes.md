# Page Équipes

Présentation des équipes de la structure : un anneau d'équipes, une fiche par équipe
(effectif rangé par poste, palmarès, chronologie), et l'administration qui va avec.

La page ne figure pas telle quelle au DAT §4.1.1 : c'est un **ajout à valider avec le
client** (cf. « Décisions à valider » plus bas), au même titre que le modèle
`teams` / `players` livré le 2026-09-22 (`docs/joueurs-riot.md`).

## Ce que voit le visiteur

### `/equipes` - l'anneau

Les équipes sont posées sur un **même anneau**, à égale distance du centre : la
structure s'appelle Le Cercle, aucune équipe n'est affichée au-dessus d'une autre.
Survoler (ou atteindre au clavier) un médaillon affiche l'équipe au centre de
l'anneau - nom, devise, division, effectif, dernier résultat ; un clic ouvre sa fiche.

- Sous 640 px, l'anneau laisse la place à une **liste** (même contenu) : un cercle de
  320 px de large ne se survole pas au doigt. Une seule des deux formes est dans le
  flux à la fois, donc une seule est atteignable au clavier.
- Le centre de l'anneau est décoratif (`aria-hidden`) : tout ce qu'il montre est
  répété dans le lien de chaque équipe pour les lecteurs d'écran.
- Sous l'anneau : le **staff sans équipe** (`/api/players?without_team=true`) -
  décision développeur du 2026-09-27 : uniquement les joueurs cochés
  `is_global_staff` en administration (head coach, manager général,
  recruteur…), pas tous les joueurs sans équipe. Un joueur communauté créé par
  le bot Discord du classement (`/lier`, cf. `docs/discord-classement.md`) est
  aussi sans équipe mais n'y apparaît pas tant qu'un administrateur ne l'a pas
  coché ou rattaché à une équipe.

### `/equipes/<slug>` - la fiche d'une équipe

1. **En-tête** : bandeau illustré en trame (jamais en fond plein : le titre doit rester
   lisible dans les deux thèmes), logo, nom, devise.
2. **Identité à gauche, histoire à droite** : division, jeu, année de création, effectif
   et présentation d'un côté, avec le **palmarès** dessous ; la **chronologie** de
   l'autre. La frise se lit ainsi dès le haut de la page, sans avoir à passer tout
   l'effectif.
   - *Palmarès* : les jalons « Résultat » qui portent une place, du plus récent au plus
     ancien, avec la teinte de la médaille pour les trois premières places.
   - *Chronologie* : frise verticale, l'étape la plus récente en haut ; les pastilles
     sont **ouvertes** (fond transparent) et le trait passe derrière - le cercle,
     encore. En colonne, tout se range à droite du trait (`compact`) ; la variante
     alternée (date d'un côté, étape de l'autre) reste dans le code pour un usage en
     pleine largeur.
3. **Composition** : les cinq postes sur une seule ligne, dans l'ordre de la carte
   (top, jungle, mid, ADC, support), **tous au même niveau** : aucun poste n'est mis en
   avant. La ligne occupe 80 % de la largeur utile et les postes se répartissent d'un
   bord à l'autre. Un poste sans titulaire garde sa place. Sur petit écran la ligne
   **défile** plutôt que de se replier : l'ordre des postes est l'information.
4. **Remplaçants et staff** côte à côte, une moitié de page chacun : ces deux groupes
   dépassent rarement trois fiches. Seul présent, un groupe garde sa colonne.

### Le médaillon d'un joueur

Nos joueurs sont « en ligne » : pas de portrait. L'identité vient donc de
l'**icône d'invocateur** (déjà en base, aucune saisie), traitée en encre (noir et
blanc au repos, couleur au survol), du pseudo en typographie d'affichage, du drapeau
et de l'**emblème de rang**. Un point rouge signale une partie en cours.

Un clic ouvre la fiche détaillée : phrase signature, présentation, champions fétiches,
moment marquant, arrivée au Cercle, réseaux, puis **les comptes de jeu** - un bloc par
compte (le principal et ses smurfs), avec les rangs **SoloQ et Flex**, le bilan et les
champions récents. **Tous ces blocs sont facultatifs** et n'apparaissent que s'ils sont
remplis : une fiche sans récit affiche l'identité et les comptes, sans cadre vide ni
« - » de remplissage. Sans avatar ni compte Riot, il reste les initiales et le pseudo.

Les rangs ne sont montrés qu'à cet endroit : pas de pastille en tête de fiche, le bloc
des comptes suffit. Les deux files sont servies parce qu'elles arrivent dans le même
appel Riot (table `riot_ranks`) : les montrer toutes les deux ne coûte aucune
synchronisation de plus. Le **classement du site**, lui, reste la SoloQ seule
(DAT §4.1.4) et ne charge pas ces rangs.

Les **champions fétiches sont automatiques** : ce sont les trois champions les plus
joués du compte principal (`riot_accounts.recent_champions`, alimenté par la
synchronisation Riot). La saisie de l'administration ne sert que de surcharge, pour
montrer autre chose que la SoloQ du moment.

## Ce que saisit l'administration

Deux nouvelles rubriques, `Équipes` et `Joueurs`. Dans les deux, **seul le champ marqué
d'une étoile rouge est obligatoire** (le nom, le pseudo) : tout le reste est facultatif
et signalé comme tel.

### Équipe

Nom*, adresse (slug), jeu, division, devise FR/EN, logo, bandeau, présentation FR/EN,
date de création, ordre d'affichage, visibilité - **et sa chronologie**, saisie dans le
même formulaire.

La chronologie envoyée **remplace** l'ancienne à l'enregistrement (même principe que les
phases d'un événement) : un seul aller-retour, rien à fusionner. Chaque jalon porte une
date, une nature (création, roster, résultat, annonce, autre), un titre FR/EN, un détail
FR/EN, un lien, une visibilité ; un jalon « Résultat » ajoute une compétition et une
place (ou une plage de places, « 5e à 8e »).

> Un jalon « Résultat » avec une place alimente **à la fois** la frise et le palmarès :
> une seule saisie, deux affichages. C'est le choix retenu plutôt que deux tables
> séparées.

Il n'y a **aucun lien automatique avec les événements** : une équipe du Cercle n'est pas
identifiable dans un bracket saisi en texte libre (`event_matches.a_name`). Les résultats
sont donc tenus à la main par l'administration, ce qui laisse aussi enregistrer des
compétitions qui ne sont pas organisées par la structure.

### Joueur

La fiche est rangée en **trois panneaux** plutôt qu'empilée sur une seule page ; les
réglages (avatar, pays, date d'arrivée, Discord, ordre, visibilité, suppression) restent
en colonne de droite quel que soit le panneau, et un seul bouton « Enregistrer » vaut
pour l'ensemble.

| Panneau | Ce qu'il contient |
| --- | --- |
| **Général** | Pseudo*, équipes (une ou plusieurs), poste, remplaçant, présentation FR/EN |
| **Récit** | Phrase signature FR/EN, champions fétiches (surcharge), moment marquant FR/EN, arrivée au Cercle FR/EN, réseaux |
| **Riot Games** | Jusqu'à 3 emplacements Riot ID, le premier comme compte principal |

Un envoi refusé rouvre le panneau qui porte la première erreur, et le sélecteur FR/EN
n'apparaît que sur les panneaux qui portent du texte.

Les **comptes Riot se saisissent en Riot ID directement** (« Pseudo#EUW »), dans trois
emplacements fixes : le premier est le compte principal (rang SoloQ, rang Flex et
champions les plus joués de la fiche), les deux autres ses smurfs. Rien n'oblige à
enregistrer la fiche avant de les remplir - les trois emplacements sont saisissables dès
la création, et rattachés en une fois à l'enregistrement (`syncAccounts`, comparaison
avec les comptes déjà rattachés : les nouveaux sont créés, les emplacements vidés sont
détachés). Effacer un Riot ID détache le compte (il reste au classement, simplement sans
joueur) ; supprimer le joueur, lui, **supprime ses comptes** avec leurs rangs et leurs
parties (voir plus bas - c'était l'inverse avant le 2026-09-23).

Chaque appel à Riot (résoudre un Riot ID) est volontairement **non bloquant** : la fiche
est déjà enregistrée, une clé absente ou un Riot ID inconnu s'affiche sous l'emplacement
concerné sans faire échouer le reste.

> La limite de trois comptes est tenue **dans l'administration seulement** (`MAX_RIOT_ACCOUNTS`
> dans `AdminPlayerEditor.tsx`) : ni la base ni l'API ne la connaissent, pour ne pas gêner
> les comptes ajoutés par le bot Discord ni ceux de la communauté.

Les champions fétiches restent saisissables en clair (« Lee Sin ») pour forcer un choix :
la vignette est retrouvée depuis Data Dragon, casse et espaces ignorés
(`riot_assets.champion_key`). Laissés vides (le cas normal), ce sont les champions les
plus joués qui s'affichent.

## Plusieurs équipes pour une même personne

Une fiche peut appartenir à **plusieurs équipes** (un manager qui suit deux équipes, un
coach partagé) : la table `player_teams` (`player_id`, `team_id`, `sort_order`) remplace
l'ancienne colonne `players.team_id`. La personne figure dans l'effectif de chacune de ses
équipes sur le site, et la fiche d'administration coche les équipes une à une.

- **Équipe principale** : la première de la liste (`sort_order` 0, donc la première cochée).
  Elle sert quand un affichage n'en montre qu'une seule : le badge de la ligne au classement
  et les tuiles « En ce moment ». Le filtre par équipe du classement, lui, les connaît toutes
  (`AccountPlayer.teams`).
- **Podium d'équipes** : seuls les **titulaires** aux cinq postes (top, jungle, mid, ADC, support,
  `PODIUM_POSITIONS` dans `riot_accounts.py`) rapportent des points, avec leur compte principal.
  Remplaçants, polyvalents (`fill`), coachs, managers et autres staffs ne comptent pas, même avec un
  compte Riot au classement : sinon l'équipe la plus nombreuse gagnerait. Un titulaire de plusieurs
  équipes compterait pour chacune ; deux titulaires saisis au même poste comptent tous les deux.
- **Sous-titre d'une fiche** : `team_name` regroupe les noms (« Alpha, Bravo »).
- **Manager d'équipe** (`own_team_players`) : il gère **toutes** les équipes de sa propre
  fiche (`player_scope` renvoie une liste). Il place un joueur dans l'une ou l'autre de ses
  équipes, jamais dans une équipe qu'il ne gère pas, et ne retire pas un joueur de toutes ses
  équipes ; les équipes d'un joueur partagé hors de son périmètre sont conservées.
- **Poste et statut de remplaçant** restent portés par la personne, pas par chaque équipe :
  un même poste vaut pour toutes ses équipes.
- **Migration** : au premier démarrage, `init_db` recopie `players.team_id` dans
  `player_teams` (`backfill_statements`, une seule fois). La colonne n'est plus lue ni écrite,
  mais elle reste en base (retour arrière possible) : `ALTER TABLE players DROP COLUMN team_id`
  la retire à la main quand la mise en production est validée.

## Postes et fonctions de staff

`PLAYER_POSITIONS` : les cinq postes de jeu, `fill`, puis les fonctions de staff `coach`,
`manager`, `analyst`, `stylist` (styliste), `community_manager` et `other`. Les fonctions de
staff (`STAFF_POSITIONS`, sauf `other`) sont posées par l'administration : la personne ne les
change pas depuis la page Compte, elles ne comptent pas au podium et rangent la fiche dans le
staff de l'équipe. Un poste de plus demande de modifier ensemble `Position` (backend), la
contrainte `CHECK` et la longueur de la colonne dans `schema.py`, `POSITIONS` et les libellés du
frontend. Au démarrage, `init_db` élargit la colonne `players.position` (varchar 20) et remplace
sa contrainte sur une base existante (`position_statements`), sans rien faire si elle est à jour.

## Une fiche pour chaque compte du site

La fiche est le **profil de la personne**, reliée au compte par le Discord (`discord_id`).

- **Inscription** (`/api/auth/discord/complete-signup`) et **connexion** d'un compte existant :
  `get_or_create_player_by_discord`. Si une fiche porte déjà ce Discord (staff ou joueur
  pré-rempli par l'administration), elle est retrouvée telle quelle, jamais doublée ; sinon une
  fiche discrète est créée (pseudo Discord tronqué à 60 caractères, sans équipe, non certifiée).
- **Pré-remplissage** : saisir la fiche d'une personne avec son Discord avant son inscription suffit,
  elle la retrouve à sa première connexion. L'administration refuse (409) une seconde fiche pour le
  même Discord : la plus ancienne ferait foi, la nouvelle serait ignorée.
- **Liste publique** (`/api/players`) : une fiche sans équipe, sans staff global et sans compte Riot
  visible n'y figure pas (un inscrit qui n'a rien lié n'est pas exposé).
- **`/delier` et la page Compte** ne suppriment plus la fiche d'une personne qui a un compte sur le
  site : c'est son profil. Un Discord sans compte du site garde l'ancien comportement.

## Suppression d'un joueur

Supprimer une fiche joueur supprime **aussi ses comptes Riot** (rangs et parties compris,
en cascade SQL). Décision développeur du 2026-09-23 : auparavant les comptes restaient,
simplement détachés - mais le PUUID étant unique, le même Riot ID ne pouvait alors plus
être rattaché à une nouvelle fiche. Les comptes de la communauté (sans `player_id`) ne
sont pas concernés.

## Rafraîchissement des rangs

Rattacher un Riot ID (comme tout ajout de compte) dépose une synchronisation dans la file
d'attente, mais **le worker qui la vide ne tourne que si `RIOT_SYNC_ENABLED=true`**
(`app/main.py`, lifespan). Livré à `false` tant que la clé de développement Riot expire
toutes les 24 h (cf. CLAUDE.md, contrainte n°1). Concrètement :

- **Activé** (`RIOT_SYNC_ENABLED=true`, clé Production) : chaque ajout de compte est
  synchronisé quasi tout de suite (le temps de vider la file), et une tâche périodique
  toutes les `RIOT_SYNC_INTERVAL_SECONDS` (15 min par défaut) rafraîchit tout le
  classement - largement plus d'une fois par jour.
- **Désactivé** (valeur livrée) : un Riot ID ajouté en administration est résolu (la fiche
  connaît son PUUID), mais rang et champions restent vides tant qu'un rafraîchissement
  n'a pas été déclenché à la main (`app/cli/riot_sync.py`, ou le bouton admin
  « Synchroniser »).

## Côté code

| Rôle | Fichier |
| --- | --- |
| Colonnes ajoutées | `app/db/schema.py` (`teams`, `players`, tables `player_teams` et `team_milestones`) |
| Rangs par file servis avec les joueurs | `app/services/riot_accounts.py` (`ranks_for_accounts`), `RiotAccountOut.ranks` |
| Modèles | `app/models/player.py` (`MilestoneIn/Out/Admin`, `SignatureChampion`) |
| Lecture / écriture | `app/services/teams.py` (`list_milestones`, `replace_milestones`) |
| API | `app/api/teams.py` (chronologie servie avec l'équipe) |
| Vignettes de champions | `app/services/riot_assets.py` (`champion_key`) |
| Données frontend | `frontend/src/data/teams.ts`, `frontend/src/data/riot.ts` |
| Anneau, médaillons, frise | `frontend/src/components/teams/` |
| Pages | `frontend/src/pages/Teams.tsx`, `TeamDetail.tsx` |
| Administration | `frontend/src/pages/admin/AdminTeams.tsx`, `AdminTeamEditor.tsx`, `AdminPlayers.tsx`, `AdminPlayerEditor.tsx`, `components/admin/MilestoneEditor.tsx` |
| Style | `frontend/src/styles/app.css`, section « Page Équipes » |

Les listes fermées restent alignées de part et d'autre (un test le vérifie pour les
deux premières) : `MILESTONE_KINDS` / `PLAYER_POSITIONS` côté backend, la contrainte
`CHECK` du schéma, et `MILESTONE_KINDS` / `POSITIONS` côté frontend.

Aucune couleur n'est codée en dur : tout passe par les jetons de `theme.css`
(les médailles réutilisent `--color-medal-*`, déjà là pour le podium des événements).

## Décisions à valider avec le client

1. **La page Équipes elle-même** et sa place dans le menu (entre Actualités et Events) :
   elle ne figure pas au DAT §4.1.1.
2. **Le récit d'une fiche joueur** (phrase signature, champions fétiches, moment
   marquant, arrivée au Cercle) : ajout au DAT, entièrement facultatif. À confirmer
   avec les joueurs eux-mêmes - quatre champs remplis valent mieux que dix à moitié.
3. **Devise, bandeau et date de création d'une équipe** : ajouts au DAT.
4. **Chronologie et palmarès tenus à la main**, sans lien avec le module Événements
   (voir plus haut). Si le client veut un lien automatique, il faudra identifier les
   équipes dans les brackets - donc changer la saisie des matchs.
5. **Une seule table pour la frise et le palmarès** (`team_milestones`) plutôt que deux
   modèles séparés.
6. **Le classement SoloQ n'est pas repris sur la page Équipes** : la fiche d'un joueur
   montre les rangs de ses comptes (SoloQ **et** Flex), le classement reste la page
   dédiée et SoloQ seule (DAT §4.1.4). Afficher la Flex sur les fiches est un ajout au
   DAT - elle est déjà en base, cf. `docs/joueurs-riot.md`.
