# Événements - compétitions, bracket, résultats

La page **Events** présente les tournois, compétitions internes, concours et animations du
staff : ce qui se joue en ce moment, ce qui arrive, ce qui s'est passé. Chaque événement a sa
page (`/events/<adresse>`) avec présentation, bracket ou poules, podium et visuels.

Tout se gère dans **Administration → Événements**.

## Où ils apparaissent

- **Page Events** : bandeau (carrousel s'il y en a plusieurs) des événements **en cours** et de ceux
  mis en avant, puis trois listes : **en cours**, **à venir** (du plus proche au plus lointain) et
  **terminés** (du plus récent au plus ancien, par année, avec « Afficher plus »). Filtre par type.
  Le bandeau met en avant sans rien retirer : un événement y figure aussi dans sa catégorie, et reste
  atteignable en descendant dans la page.
- **Accueil** : la carte du Hero montre les événements en cours (un carrousel compact s'il y en
  a plusieurs) avec **l'affiche en miniature**, et, dessous, le prochain événement à venir. À défaut d'événement en cours, la
  carte affiche le prochain avec son compte à rebours. Une compétition **planifiée** y montre ses
  **cinq prochains matchs** (heure, logos, équipes) à la place du résumé ; le bloc mène à son planning. La section « Events » liste les
  événements en cours puis à venir (à défaut, les derniers terminés) ; elle disparaît s'il n'y
  en a aucun. Chaque élément mène à la page de l'événement.
- Le **bandeau** de la page Events montre les mêmes « Prochains matchs » sous le texte de chaque
  compétition en cours (`next_matches`, 5 au plus (`MAX_NEXT_MATCHES`), de quoi couvrir une journée d'un championnat à dix
  équipes, calculés par `services/events.next_matches`). Chaque ligne est symétrique : logo et nom
  de chaque équipe de part et d'autre, **jour et heure** au centre (« En cours » pour un match
  commencé) avec le format (BO) dessous. Dans un conteneur étroit (carte de l'accueil, mobile), le nom
  passe sous le logo.
- **Mise en avant** : une case « Mettre en avant en premier » dans la colonne de droite de l'éditeur
  (`events.is_featured`) fait passer l'événement devant les autres sur l'accueil et sur le bandeau,
  même s'il n'a pas commencé (un événement à venir mis en avant rejoint alors le bandeau, tout en restant
  dans la liste des événements à venir). La règle générale reste « en cours, puis à venir ». La
  coche **s'enlève toute seule** : l'API ne la sert (`is_featured`) que tant que l'événement n'est ni
  terminé ni annulé, et l'éditeur affiche cet état effectif.
- Ces pages se relisent toutes les minutes : un événement qui commence apparaît sans recharger.

## Le statut se calcule tout seul

Aucun statut à saisir : il se déduit des dates à chaque lecture (`phase`).

| Statut | Condition |
|---|---|
| À venir | le début est dans le futur |
| En cours | commencé, et la fin (`ends_at`) n'est pas passée |
| Terminé | le reste |

**Sans heure de fin**, un événement est « en cours » pendant `DEFAULT_DURATION_HOURS` (3 h,
`backend/app/services/events.py`, miroir dans `frontend/src/data/events.ts`) : renseigne une fin
pour un tournoi sur plusieurs jours. **Annulé** est un simple drapeau : l'événement reste
visible, marqué « Annulé », et n'est plus mis en avant à l'accueil. **Brouillon** = invisible du
public (choix « Publication » dans l'éditeur).

## Saisir un événement

L'éditeur a cinq onglets ; une barre **« Modifications non enregistrées - Enregistrer »** reste
collée en bas de l'écran dès qu'il y a quelque chose à sauvegarder (inutile de remonter en haut).

1. **Informations** : titre et résumé FR/EN, type, dates, jeu, lieu, dotation, présentation
   (Markdown léger), statut d'inscription et lien d'inscription (bouton « S'inscrire » quand les
   inscriptions sont ouvertes), lien du stream, **lien de bracket externe** (Hexcore, Challonge,
   start.gg… en complément ou à la place du bracket saisi), couverture, aperçu de la carte.
2. **Règlement** : texte (Markdown léger, version FR et EN) et/ou **lien vers un document externe**
   (Google Doc, PDF, Notion…). Voir « Règlement et planning » plus bas.
3. **Bracket, poules & planning** : une ou plusieurs *phases* (poules, championnat, playoffs…),
   chacune avec son format, la date, l'heure et le format (BO) de chaque match, puis les logos des
   équipes. Voir ci-dessous.
4. **Résultats** : podium et classement final (voir ci-dessous).
5. **Visuels** : images de résultats du graphiste et photos, en galerie avec agrandissement.

### Formats de phase

- **Élimination directe** : effectif libre ; les exempts sont placés automatiquement (les têtes
  de série passent le premier tour).
- **Double élimination** : **winner bracket**, **loser bracket** et grande finale. **4, 8, 16, 32
  ou 64 participants exactement** (sans exempts).
- **Poules** : chaque équipe rencontre les autres de sa poule ; répartition « en serpentin » selon
  les têtes de série ; classement calculé en **victoires, défaites et points** (pas de nul ni de
  score pour/contre) : plus de points d'abord, puis plus de victoires, puis moins de défaites. Un match
  à égalité sans vainqueur désigné n'est pas compté. Le tableau public affiche aussi les **parties
  jouées** (J = victoires + défaites), calculées à l'affichage : ni colonne en base, ni saisie. Les
  **points** : voir « Points au classement » plus bas.
- **Championnat** (`league`) : une seule poule où tout le monde rencontre tout le monde, en
  **aller simple ou aller-retour** (les matchs retour suivent l'aller, côtés inversés ; « Journée N »).
  Même classement calculé que les poules. Les **poules** proposent aussi aller / aller-retour.
- **Classement saisi à la main** (poules et championnat) : pour une compétition passée, on peut
  renseigner directement le classement final (table `event_standings`) au lieu de retracer chaque
  match (on saisit V et D ; J s'en déduit). Il remplace le classement calculé.
- **Format libre** (`free`) : aucun tableau généré, on ajoute soi-même les matchs **journée par
  journée** (rencontres choisies, éliminatoires, barrages…). Voir « Format libre » plus bas.
- **Concours / classement sans arbre** : pas de phase, seulement l'onglet Résultats (et Visuels).

> **Mise à jour d'une base existante** : la liste des formats acceptés par la contrainte
> `event_stages_format_check` suit le schéma toute seule au démarrage (`check_statements`,
> `app/db/schema.py`) : rien à exécuter à la main pour `league` ni pour `free`.
>
> **Colonnes retirées de `event_standings`** (`played`, `draws`, `score_for`, `score_against`,
> `points`) : le schéma ne supprime jamais de colonne. Elles ont une valeur par défaut et ne gênent
> aucune insertion ; pour les retirer une fois la mise en production validée :
> `ALTER TABLE event_standings DROP COLUMN played, DROP COLUMN draws, DROP COLUMN score_for,
> DROP COLUMN score_against, DROP COLUMN points;`

## Format libre

Pensé pour une phase qui ne suit pas un format tout fait : par exemple une **phase retour** jouée
deux jours par semaine, avec des affiches choisies par le staff (le premier contre le dernier,
matchs éliminatoires…) plutôt qu'un aller-retour où tout le monde se croise.

- **Saisie** : dans l'onglet « Bracket, poules & planning », une phase au format « Format libre »
  n'a pas de générateur. Elle se découpe en **journées, comme un championnat** : le bouton
  **« Ajouter la journée n »** crée une journée avec un premier match, **« Ajouter un match à la
  journée n »** la complète (une heure après son dernier match, ou sans date). Une journée peut
  s'étaler sur plusieurs jours, comme en championnat. Chaque match se règle comme ailleurs (équipes,
  date et heure, BO, statut, score, trophée du forfait), avec en plus sa **journée** (pour le
  déplacer) et ses **points**, et une corbeille pour le supprimer. Le raccourci « Planifier cette
  journée » marche comme en championnat.
- **Numéro de journée** : c'est celui saisi (« Ajouter la journée n » prend le suivant, le menu
  « Journée » d'un match le change), pas un calcul à partir des dates. Quand une journée contient des
  matchs de plusieurs jours, le bouton **« Une journée par jour »** les renumérote d'après leurs
  dates (samedi = journée 1, dimanche = journée 2…, les matchs sans date en dernier), scores,
  horaires et points conservés. Il sert notamment aux phases saisies au départ en « semaines »
  (samedi et dimanche dans la même), qui s'affichent sinon telles quelles en « Journée n ».
- **Points par match** : par défaut le vainqueur gagne `POINTS_PER_WIN` (1) et le perdant 0. Les
  cases « Pts vainq. » et « Pts perd. » d'un match remplacent ces valeurs pour CE match (de -99 à
  99, `MAX_MATCH_POINTS`) : 2 points pour une victoire du dernier du classement, 1 point de
  consolation au perdant d'un barrage… Case vide = valeur par défaut. Colonnes
  `event_matches.win_points` / `loss_points` (`services/brackets.match_points`, miroir `matchPoints`
  dans `data/events.ts`).
- **Barème affiché** : un match au barème particulier l'annonce sous son score dans l'onglet Bracket
  (« Victoire : 3 pts », et « Défaite : 1 pt » si le perdant marque), avant comme après avoir été
  joué. Au classement (onglet Bracket et rappel à côté du planning), une équipe qui a gagné des
  points grâce à ces barèmes a son total suivi de « (+2 bonus) » : `bonus` = points calculés moins
  `POINTS_PER_WIN` par victoire (« (-1 malus) » s'il est négatif), calculé par le serveur
  (`StandingRow.bonus`, `services/brackets.standings`). Pas de bonus affiché pour un total ajusté à
  la main ni pour un classement saisi à la main : le détail n'y est pas connu.
- **Classement** : le menu « Classement » de la phase choisit un **championnat placé avant elle**
  (`event_stages.counts_toward`, position du championnat dans l'événement, 0 = première phase). Les
  victoires, défaites et points de ses matchs **s'ajoutent alors au classement de ce championnat** :
  un seul classement pour la phase aller et la phase retour, calculé à chaque lecture. La phase en
  format libre affiche ce même classement (avec la mention « Ces matchs comptent pour le classement
  de … »), le championnat signale « Ce classement compte aussi les matchs de … », et le rappel du
  classement à côté du planning n'apparaît qu'une fois. Sans championnat choisi, la phase a son
  propre classement, calculé de la même façon. À l'ajout d'une phase en format libre, le dernier
  championnat placé avant elle est présélectionné ; déplacer ou supprimer des phases garde le lien
  tant que le championnat reste avant elle (sinon il retombe sur « classement propre »).
- Les **points ajustés à la main** du championnat (bloc « Points au classement ») s'appliquent au
  total cumulé, matchs du format libre compris (le bloc les inclut dans ses points calculés). Un
  **classement saisi à la main** sur le championnat le remplace entièrement, matchs du format libre
  compris : c'est un résumé figé.
- **Affichage** : les matchs s'affichent comme ceux d'un championnat, seulement une fois annoncés
  (date, report ou résultat), par journée dans l'onglet Bracket. Au planning, chaque ligne porte
  « Phase retour · Journée n » (nom de la phase et numéro de la journée). Les matchs datés
  alimentent aussi les « Prochains matchs » du bandeau et de l'accueil.

## Règlement et planning

Pensés pour une compétition interne qui se joue en championnat (par exemple tous les vendredis,
samedis et dimanches), mais valables pour tout événement.

### Règlement

Un onglet **Règlement** apparaît sur la page de l'événement dès que l'un de ces champs est rempli
(onglet « Règlement » de l'éditeur) :

- le **texte** (`rules`, `rules_en`), même Markdown léger que la présentation ; sans version
  anglaise, le français s'affiche ;
- un **document PDF à télécharger** (`rules_file_url`), importé sur le site depuis l'éditeur (10 Mo au
  plus, stocké sous `/media/<id>.pdf` comme les images) : bouton « Télécharger le règlement (PDF) » ;
- un **lien** (`rules_url`) vers un document hébergé ailleurs : bouton « Lire le règlement complet ».
  Sans texte, une phrase explique ce que mènent les boutons.

Les trois se combinent : le texte sur le site, le PDF et le lien en complément. L'import
(`POST /api/admin/media/document`, permission « événements ») n'accepte que les fichiers `.pdf`
qui commencent par la signature PDF : un autre fichier renommé est refusé.

### Planning

Un onglet **Planning** (sur le modèle du calendrier de LoL Esports) apparaît dès qu'un match a une date.
Il n'y a **pas de second jeu de données** : le planning, c'est les matchs de la phase (par exemple un
championnat) auxquels on ajoute une date et une heure. On saisit donc le calendrier et les
scores **au même endroit** (onglet « Bracket, poules & planning »), et le classement, déjà calculé à
partir des scores, suit tout seul.

- **Classement** : il se lit dans l'onglet « Bracket » (pas en double sous le planning). Pour un
  championnat ou des poules, il est **calculé à chaque lecture** à partir des scores saisis dans les
  matchs : parties jouées, victoires, défaites, points, avec logos et fiches des équipes. Rien à ressaisir, il
  se met à jour dès qu'un score est enregistré, y compris en cours de compétition (un classement saisi
  à la main, s'il existe, le remplace).
- **Points au classement** : par défaut une victoire vaut `POINTS_PER_WIN` point (1, dans
  `services/brackets.py`, miroir dans `data/events.ts`), donc les points suivent les victoires. Comme les
  manches ne rapportent pas toujours les mêmes points (un 2-0 peut valoir plus qu'un 2-1), le bloc
  **« Points au classement »** de la phase (éditeur, sous le classement saisi à la main) permet de saisir
  les points d'une équipe : la valeur saisie **remplace** celle calculée, case vide = calcul automatique,
  et le classement se réordonne en conséquence. Le bouton « Reprendre les points calculés » pré-remplit
  chaque équipe avec ses points calculés, à modifier ensuite (ils restent alors figés tant qu'on ne les
  efface pas). Les ajustements valent aussi pour un classement saisi à la main (dont l'ordre est conservé).
  Table `event_points` (`stage_id`, `group_name`, `name`, `points`), supprimée avec la phase ; l'équipe
  est retrouvée par son nom, casse indifférente. Les ajustements sont tracés dans le journal d'audit.
- **Onglet Bracket d'un championnat** : le classement d'abord, puis **en dessous** les rencontres
  « Journée n ». Seuls les matchs **déjà annoncés** y figurent (une date, un report ou un résultat) :
  les suivants ne sont pas connus à l'avance et n'apparaissent pas. Pour des poules, toutes les
  rencontres sont listées (elles sont connues d'emblée).
- Les rencontres de poule portent les logos des équipes, comme le planning ; classement et scores sont
  affichés en grands chiffres.
- Une **semaine à la fois** (du lundi au dimanche), les matchs rangés **par jour puis par heure**, avec
  les logos et le score une fois joué (vainqueur en gras). Chaque ligne est **symétrique** : équipe,
  **horaire** (ou score une fois joué, l'heure passant dessous) au centre, équipe, avec le format (BO)
  sous l'horaire.
- **Rappel du classement** : sur grand écran, le planning occupe la gauche de l'onglet et un rappel du
  classement actuel (rang, équipe, victoires, défaites, points ; une table par poule) reste visible à droite,
  avec un lien vers le classement complet de l'onglet Bracket. Il n'apparaît que pour une phase en poules
  ou en championnat qui a un classement ; sur mobile, il passe sous le planning. Flèches pour changer de semaine, bouton
  « Prochains matchs » pour revenir à la semaine en cours. À l'ouverture : la première semaine qui
  contient encore un match à venir ou en cours, à défaut la dernière.
- Pour une compétition **en cours ou à venir** qui a un planning (des matchs datés ou reportés), l'onglet Planning passe **en premier** dans la
  barre et s'ouvre à l'arrivée ; sinon l'ordre habituel, et le premier onglet s'ouvre. L'onglet est dans l'adresse (`#schedule`, `#rules`…), c'est ce qu'utilisent
  le bandeau et l'accueil.
- **Dates dans le fuseau du visiteur**, comme les autres dates du site.
- Un match est « **en cours** » jusqu'à `LIVE_WINDOW_HOURS` (4 h) après son heure prévue tant que son
  résultat n'est pas saisi (`services/events.py`, miroir dans `frontend/src/lib/schedule.ts`).
- **Format** : BO1, BO3 ou BO5 (`best_of`), affiché sur la ligne du match. Le score se saisit en
  manches gagnées (2-1).
- **Statut** : *Reporté* (`postponed`) sort le match du calendrier, il va dans « Matchs reportés »
  jusqu'à ce qu'on lui redonne une date et un statut normal. **Un match sans date et sans statut
  n'est pas affiché** : sa date n'est simplement pas encore connue. *Forfait* (`forfeit`) exige un
  vainqueur : le trophée de l'éditeur le désigne (et pose le statut), ou un score qui départage.
  Le forfait compte comme une victoire au classement.
- Saisie : un match a un champ date/heure, un format et un statut. Le raccourci **« Planifier cette
  journée »** (au-dessus de chaque journée) pose le premier match, l'écart entre deux matchs et, si la
  journée s'étale sur plusieurs jours (vendredi, samedi, dimanche), le nombre de matchs par jour
  (le jour suivant, même heure). Le même raccourci applique un **format (BO) global** à tous les
  matchs de la journée (retenu pour les journées suivantes, vide = formats inchangés). Les horaires et
  les formats restent modifiables match par match.
- **Couleurs** : pour une équipe du Cercle, la couleur de la page Équipes part du bord de la ligne
  (liseré de 3 px puis dégradé à 18 % au plus) et s'efface vers le fond du thème avant le « contre »
  central (`.match-tint`, `styles/app.css`). Une équipe externe prend la **moyenne des couleurs du
  centre de son logo** (moitié centrale, fond transparent ignoré ; `media.center_color`), calculée à la
  lecture et gardée en mémoire (`media.logo_color`) : rien à saisir ni à stocker. Un logo blanc, noir ou
  gris n'a pas de couleur à reprendre : pas d'accent, comme sans logo. Une équipe du Cercle garde la
  couleur de la page Équipes, même avec un logo propre à l'événement. Mêmes accents sur les « Prochains
  matchs » du bandeau et de l'accueil.

### Équipes inscrites et logos

Le bloc **« Équipes inscrites »** de l'éditeur (haut de l'onglet « Bracket, poules & planning ») est la
liste de référence de la compétition, dans l'ordre des têtes de série. Le générateur de tableau la
reprend (bouton « Utiliser les équipes inscrites »), et les noms d'équipes des matchs se complètent à
partir d'elle ; un nom absent de la liste est signalé (faute de frappe probable). Pour une équipe du
Cercle, la liste propose les noms de la page Équipes. Les équipes citées dans des matchs mais pas
dans la liste (événement existant) s'y ajoutent d'un clic.

Un match garde des **noms en texte libre** (aucun lien vers la table `teams`, comme pour le reste des
brackets : un futur import n'a rien à changer). Le logo et la fiche se retrouvent ainsi :

- **équipe du Cercle** : reconnue par son **nom exact** (casse indifférente) avec une équipe visible de
  la page Équipes : son logo et le lien vers sa fiche sont repris tout seuls, rien à saisir ;
- **équipe externe** : son logo se saisit sur sa ligne de la liste des équipes inscrites (table
  `event_participants`, propre à l'événement, supprimée avec lui) ; sans logo, ses initiales ;
- un logo saisi pour l'événement **prime** sur celui de l'équipe du Cercle (logo spécifique).

La résolution se fait à la lecture (`teams` dans le détail de l'événement, `a_logo_url` / `b_logo_url`
et les couleurs dans `next_matches`) : renommer une équipe du Cercle ou changer son logo se répercute partout.

### Utiliser l'éditeur de bracket

1. Ajoute une phase, choisis son format.
2. Colle la liste des participants (un par ligne, de la tête de série n° 1 à la dernière), puis
   **Générer** : le tableau vide se crée.
3. Saisis les scores. **Dès que tu sors d'un match** (clic ailleurs, tabulation), le serveur
   recalcule la suite du tableau - le vainqueur avance, le perdant « tombe » dans le loser bracket -
   **sans enregistrer l'événement**. Les emplacements grisés « Automatique » sont calculés, jamais
   saisis ; corriger un score met à jour la suite. Rien n'est conservé tant que tu n'enregistres pas
   (la barre du bas te le rappelle).
4. Un **forfait** sans score se désigne avec le trophée à côté du nom.

Changer le format d'une phase vide son tableau ; régénérer un tableau déjà commencé demande
confirmation (les scores sont perdus).

### Podium et classement final

L'onglet Résultats liste les places. Les **trois premières** forment le podium sur la page (or,
argent, bronze ; le 1er au centre et le plus haut, le 2e à gauche, le 3e à droite) ; les suivantes
sont listées dessous. Des équipes éliminées au même tour **partagent une plage de places** : pour
les quatre perdants des quarts de finale d'un tableau de 8, saisis la place **5** et « jusqu'à » **8**
(affiché « 05–08 », les quatre noms sur une même ligne). Le bouton **Pré-remplir depuis le bracket**
déduit tout cela d'un arbre dont la finale est jouée : vainqueur, finaliste, puis une plage par tour
d'élimination (demi-finales 3–4, quarts 5–8…) ; en double élimination, chaque tour du loser bracket
donne une place (3e, 4e, 5–6…). À valider et compléter (dotation, points) avant d'enregistrer.

### Onglets de la page publique

La page est organisée en **onglets** (un panneau à la fois, flèches gauche/droite au clavier), dans
l'ordre de lecture d'une compétition : **À propos** → **Règlement** → **Planning** → **Bracket / poules**
→ **Résultats** (podium) → **Visuels**. Seuls les onglets qui ont du contenu existent ; s'il n'y en a
qu'un, la barre d'onglets n'est pas affichée.

## Données (à reporter dans `Mapping_BDD_Le_Cercle`)

Tables **ajoutées** (créées toutes seules au démarrage du backend) :

- `events` - l'événement (dates, type, textes FR/EN, liens, publication). Remplace l'usage de
  `posts.kind = 'event'` prévu au départ ; les colonnes « événement » de `posts` (`starts_at`,
  `game`, `registration_status`, `external_url`) restent en base, inutilisées.
- `event_stages` - les phases d'un événement (nom FR/EN, format, ordre).
- `event_matches` - les matchs, repérés par **coordonnées** (`bracket`, `group_name`, `round_no`,
  `match_no`) plus noms, scores, vainqueur, exempt.
- `event_results` - podium / classement final (`place`, `place_to` pour une plage « 5 à 8 »,
  `name`, `detail`).
- `event_images` - visuels (`url`, `caption`, ordre).
- `event_points` - points d'une équipe ajustés à la main, par phase et par poule (`group_name`, `name`,
  `points`) ; sans ligne, les points sont ceux des victoires.
- `event_participants` - équipes inscrites à l'événement (`name`, `logo_url` facultatif, ordre = tête
  de série) ; le logo sert aux équipes externes ou à un logo spécifique.

Colonnes **ajoutées** (ajoutées toutes seules au démarrage, rien à exécuter à la main) :

- `events.rules`, `events.rules_en`, `events.rules_url`, `events.rules_file_url` - le règlement ;
- `events.is_featured` - la mise en avant (réglage ; l'état effectif se déduit des dates) ;
- `event_matches.starts_at` (`timestamptz`, NULL = pas planifié), `event_matches.best_of` (1, 3 ou 5) et
  `event_matches.status` (`postponed` ou `forfeit`) - le planning ;
- `event_matches.win_points`, `event_matches.loss_points` (`smallint`, NULL = 1 au vainqueur, 0 au
  perdant) - les points d'un match du format libre ;
- `event_stages.counts_toward` (`smallint`, NULL = classement propre) - position du championnat
  qu'une phase en format libre alimente.

Valeurs fermées : `events.type` (`tournament`, `internal`, `contest`, `community` - liste
`EVENT_TYPES`, backend `app/models/event.py` et frontend `data/events.ts`),
`events.registration_status` (`soon`, `open`, `closed`, ou vide), `event_stages.format`,
`event_matches.bracket`.

## Import automatique (plus tard)

Le bracket est saisi à la main pour l'instant, mais `event_matches` ne dépend d'aucun lien entre
matchs : un futur service d'import (Challonge, start.gg… quand la plateforme sera choisie et son
API confirmée) n'aura qu'à **écrire des matchs par coordonnées** dans cette table ; l'affichage
et le calcul des classements n'ont rien à changer. À prévoir alors : un identifiant externe et un
horodatage de synchronisation sur `event_stages`.

## Décisions à valider avec le client

Le DAT (§4.1.3) ne prévoyait que des « publications d'événements » simples. Ajouts décidés côté
développeur (cf. CLAUDE.md) : table dédiée, statut déduit des dates, carrousel des événements en
cours, bracket saisi dans l'administration (quatre formats), podium, visuels, mise en avant à
l'accueil.

## Le jeu, discrètement

La structure est orientée League of Legends : le champ « Jeu » reste renseignable (utile si un
événement porte sur un autre jeu) mais il n'est jamais mis en avant. Sur l'accueil et dans les
listes, ce sont l'affiche (miniature) et les informations de l'événement qui ressortent ; le jeu
n'apparaît que comme une ligne grise discrète.
