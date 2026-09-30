# Rôles de l'administration

Décision développeur du 2026-09-30, à valider avec le client (ajout au DAT §4.1.3).

## Principe
Deux champs ajoutés en base : `users.admin_roles` et `players.admin_roles` (listes de clés
de rôle, vides par défaut). Les rôles sont des **préréglages définis dans le code**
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
Administration → **Permissions** (administrateurs seulement), deux listes :
- **Fiches joueur liées à Discord** : on nomme quelqu'un via sa fiche (`players.admin_roles`),
  même s'il ne s'est jamais connecté au site — le rôle s'applique dès sa première
  connexion avec ce Discord. Le formulaire joueur ne peut pas modifier ces rôles.
- **Comptes du site** (`users.admin_roles`) : pour ceux qui n'ont pas de fiche.
Les rôles effectifs sont l'union des deux. Passer quelqu'un administrateur reste un geste hors interface (`ADMIN_DISCORD_IDS` ou `users.is_admin`).

## Où ça se vérifie
Côté API (`app/api/deps.py` : `require_permission`, `player_scope`) — l'interface
(`frontend/src/nav/adminSections.ts`) ne fait que masquer les rubriques interdites.
