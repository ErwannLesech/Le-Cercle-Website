# Événements - compétitions, bracket, résultats

La page **Events** présente les tournois, compétitions internes, concours et animations du
staff : ce qui se joue en ce moment, ce qui arrive, ce qui s'est passé. Chaque événement a sa
page (`/events/<adresse>`) avec présentation, bracket ou poules, podium et visuels.

Tout se gère dans **Administration → Événements**.

## Où ils apparaissent

- **Page Events** : bandeau (carrousel s'il y en a plusieurs) des événements **en cours**, puis
  les événements **à venir** (du plus proche au plus lointain), puis les **terminés** (du plus
  récent au plus ancien, par année, avec « Afficher plus »). Filtre par type.
- **Accueil** : la carte du Hero montre les événements en cours (un carrousel compact s'il y en
  a plusieurs) avec **l'affiche en miniature**, et, dessous, le prochain événement à venir. À défaut d'événement en cours, la
  carte affiche le prochain avec son compte à rebours. La section « Events » liste les
  événements en cours puis à venir (à défaut, les derniers terminés) ; elle disparaît s'il n'y
  en a aucun. Chaque élément mène à la page de l'événement.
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

L'éditeur a quatre onglets ; une barre **« Modifications non enregistrées - Enregistrer »** reste
collée en bas de l'écran dès qu'il y a quelque chose à sauvegarder (inutile de remonter en haut).

1. **Informations** : titre et résumé FR/EN, type, dates, jeu, lieu, dotation, présentation
   (Markdown léger), statut d'inscription et lien d'inscription (bouton « S'inscrire » quand les
   inscriptions sont ouvertes), lien du stream, **lien de bracket externe** (Hexcore, Challonge,
   start.gg… en complément ou à la place du bracket saisi), couverture, aperçu de la carte.
2. **Bracket & poules** : une ou plusieurs *phases* (poules, puis playoffs…), chacune avec son
   format. Voir ci-dessous.
3. **Résultats** : podium et classement final (voir ci-dessous).
4. **Visuels** : images de résultats du graphiste et photos, en galerie avec agrandissement.

### Formats de phase

- **Élimination directe** : effectif libre ; les exempts sont placés automatiquement (les têtes
  de série passent le premier tour).
- **Double élimination** : **winner bracket**, **loser bracket** et grande finale. **4, 8, 16, 32
  ou 64 participants exactement** (sans exempts).
- **Poules** : chaque équipe rencontre les autres de sa poule ; répartition « en serpentin » selon
  les têtes de série ; classement calculé en **victoires et défaites** (pas de nul, de score
  pour/contre ni de points, qui n'existent pas sur League of Legends) : plus de victoires d'abord,
  puis moins de défaites. Un match à égalité sans vainqueur désigné n'est pas compté. Le tableau
  public affiche aussi les **parties jouées** (J = victoires + défaites), calculées à l'affichage :
  ni colonne en base, ni saisie.
- **Championnat** (`league`) : une seule poule où tout le monde rencontre tout le monde, en
  **aller simple ou aller-retour** (les matchs retour suivent l'aller, côtés inversés ; « Journée N »).
  Même classement calculé que les poules. Les **poules** proposent aussi aller / aller-retour.
- **Classement saisi à la main** (poules et championnat) : pour une compétition passée, on peut
  renseigner directement le classement final (table `event_standings`) au lieu de retracer chaque
  match (on saisit V et D ; J s'en déduit). Il remplace le classement calculé.
- **Concours / classement sans arbre** : pas de phase, seulement l'onglet Résultats (et Visuels).

> **Mise à jour d'une base existante** : le schéma ne modifie jamais une contrainte. Pour accepter
> le format `league`, exécuter une fois à la main :
> `ALTER TABLE event_stages DROP CONSTRAINT event_stages_format_check;`
> `ALTER TABLE event_stages ADD CONSTRAINT event_stages_format_check CHECK (format IN
> ('single_elimination', 'double_elimination', 'round_robin', 'league'));`
> (la table `event_standings` est créée toute seule au démarrage).
>
> **Colonnes retirées de `event_standings`** (`played`, `draws`, `score_for`, `score_against`,
> `points`) : le schéma ne supprime jamais de colonne. Elles ont une valeur par défaut et ne gênent
> aucune insertion ; pour les retirer une fois la mise en production validée :
> `ALTER TABLE event_standings DROP COLUMN played, DROP COLUMN draws, DROP COLUMN score_for,
> DROP COLUMN score_against, DROP COLUMN points;`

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

### Ordre de la page publique

Présentation → **résultats** (podium) → visuels → **bracket / poules** : on voit d'abord l'issue,
puis le déroulé de la compétition.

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
