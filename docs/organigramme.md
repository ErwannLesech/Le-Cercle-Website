# Organigramme de l'accueil

L'organigramme de la section « La structure » est un cercle : la direction au
centre, un disque par pôle en orbite. Passer sur un pôle (ou le toucher, ou le
sélectionner au clavier) affiche son équipe à côté.

## Où le modifier

Tout est dans le code : `ORG_HEADS` (la direction) et `ORG_BRANCHES` (les pôles)
de `frontend/src/data/about.ts`. Chaque personne a un nom, un rôle FR/EN, et
éventuellement un `discordId`. Un pôle sans membre disparaît ; `lead: true` met
la personne en premier, avec une pastille plus grande. Les pictogrammes possibles
sont `recruitment`, `management`, `community` et `style` (composants dans
`frontend/src/components/home/About.tsx`).

## Photo et fiche joueur via l'identifiant Discord

Renseigner `discordId` (clic droit sur le profil Discord, « Copier l'identifiant »,
mode développeur activé) relie la personne à sa fiche joueur :

- la photo vient de la fiche (photo choisie, sinon avatar Discord, sinon icône du
  compte Riot principal) ;
- un clic sur la personne ouvre sa fiche joueur.

L'accueil demande `GET /api/players/by-discord?ids=...` : seules les fiches
**visibles** des identifiants demandés sont renvoyées (jamais une liste de
comptes). Sans identifiant, ou sans fiche visible, la personne garde ses
initiales et n'est pas cliquable. Pour rester anonyme (c'est le cas de « R »), on
ne renseigne pas d'identifiant.
