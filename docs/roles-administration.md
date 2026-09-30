# Rôles de l'administration

Décision développeur du 2026-09-30, à valider avec le client (ajout au DAT §4.1.3).

## Principe
Un seul champ ajouté en base : `players.admin_roles` (liste de clés de rôle, vide par
défaut). Une **personne = un Discord** : son compte du site et sa fiche joueur sont deux
facettes reliées par `discord_id`, et les rôles vivent sur la fiche (la plus ancienne si
plusieurs). Nommer quelqu'un qui n'a pas de fiche en crée une (sans équipe, invisible du
site public, comme le bot Discord et la page Compte). Les rôles sont des **préréglages définis dans le code**
(`backend/app/core/permissions.py`) : ajouter ou retoucher un rôle ne demande
aucune migration. `users.is_admin` reste le rôle « administrateur » : toutes les
permissions, plus la page Permissions.

| Rôle (clé)           | Rubriques ouvertes                                            |
|----------------------|---------------------------------------------------------------|
| Administrateur       | Tout, dont **Permissions** et la synchronisation Riot         |
| Rédacteur (`editor`) | Actualités, Événements, Créateurs                             |
| Manager général (`manager`) | Équipes, Joueurs (et leurs comptes Riot)               |
| Manager d'équipe (`team_manager`) | Joueurs de **sa seule équipe**                   |

Les Partenaires restent réservés aux administrateurs. L'envoi d'images est ouvert
à tout compte ayant une rubrique. Rôles cumulables.

## Manager d'équipe
L'équipe gérée est celle de la fiche joueur rattachée au compte du site
(`players.discord_id` = `users.discord_id`) : un administrateur rattache donc sa
fiche à son équipe, sans nouvelle table. Il ne voit et ne modifie que les joueurs
(et comptes Riot) de cette équipe ; toute création est forcée dans son équipe, et il
ne peut ni changer un joueur d'équipe ni cocher « staff global » / « certifié ».
Sans équipe rattachée : 403 avec un message explicatif.

## Attribuer un rôle
Administration → **Permissions** (administrateurs seulement) :
- la liste ne montre que les personnes qui ont **déjà** des droits (administrateurs et
  titulaires d'un rôle), avec des filtres (Administrateurs, Rédacteur, Manager général…) ;
- pour nommer quelqu'un d'autre, on le **recherche par pseudo** (fiche ou compte) puis on
  l'ajoute à la liste, avant de cocher ses rôles ;
- le rôle s'applique dès la première connexion au site avec ce Discord ; décocher tous
  les rôles retire la personne de la liste au rechargement.
Le formulaire joueur ne peut pas modifier ces rôles. Passer quelqu'un administrateur reste
un geste hors interface (`ADMIN_DISCORD_IDS` ou `users.is_admin`).

## Où ça se vérifie
Côté API (`app/api/deps.py` : `require_permission`, `player_scope`) — l'interface
(`frontend/src/nav/adminSections.ts`) ne fait que masquer les rubriques interdites.
