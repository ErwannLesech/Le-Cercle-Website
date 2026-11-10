"""
Rôles et permissions de l'administration (décision développeur du 2026-09-30, à
valider avec le client).

Un seul champ en base : `players.admin_roles`, une liste de clés de rôle portée par la
fiche de la personne (le compte du site y est relié par `discord_id`). Les rôles
sont des préréglages définis ICI (pas de table de rôles) : en ajouter ou en
retoucher un ne demande aucune migration. `users.is_admin` reste le rôle
« administrateur » : il donne toutes les permissions, dont la page Permissions.

Permissions (clé = rubrique de l'administration) :
- posts, events, creators, partners, teams, players : la rubrique entière ;
- own_team_players : les joueurs de SA seule équipe (l'équipe de la fiche joueur
  rattachée à son compte par `discord_id`) - cf. app/api/deps.py ;
- coaching : l'administration du coaching payant (coachs, séances, paiements, réglages).

Le rôle `coaching_beta` n'accorde AUCUNE permission d'administration : il ouvre seulement le
coaching pendant la bêta privée (`COACHING_PUBLIC=false`), cf. `has_coaching_access`.
La page Permissions et la synchronisation Riot restent réservées aux administrateurs.
"""

from collections.abc import Iterable, Mapping
from typing import Any

PERMISSIONS: tuple[str, ...] = (
    "posts",
    "events",
    "creators",
    "partners",
    "teams",
    "players",
    "own_team_players",
    "coaching",
)

# Clé de rôle → (libellé affiché, description, permissions accordées).
ROLES: dict[str, tuple[str, str, frozenset[str]]] = {
    "editor": (
        "Rédacteur",
        "Actualités, événements et créateurs.",
        frozenset({"posts", "events", "creators"}),
    ),
    "manager": (
        "Manager général",
        "Toutes les équipes et tous les joueurs.",
        frozenset({"teams", "players"}),
    ),
    "team_manager": (
        "Manager d’équipe",
        "Les joueurs de sa propre équipe (celle de sa fiche joueur).",
        frozenset({"own_team_players"}),
    ),
    "coaching": (
        "Responsable coaching",
        "Coachs, séances, paiements, remboursements, litiges et réglages du coaching.",
        frozenset({"coaching"}),
    ),
    "coaching_beta": (
        "Bêta-testeur coaching",
        "Accès au coaching pendant la bêta privée (aucun droit d'administration).",
        frozenset(),
    ),
}

BETA_ROLE = "coaching_beta"

ROLE_KEYS: tuple[str, ...] = tuple(ROLES)


def permissions_of(user: Mapping[str, Any]) -> frozenset[str]:
    """Permissions effectives d'un compte : toutes pour un administrateur."""
    if user["is_admin"]:
        return frozenset(PERMISSIONS)
    granted: set[str] = set()
    for role in user.get("admin_roles") or ():
        if role in ROLES:  # une clé retirée du code n'accorde plus rien
            granted |= ROLES[role][2]
    return frozenset(granted)


def has_any(user: Mapping[str, Any], needed: Iterable[str]) -> bool:
    return not permissions_of(user).isdisjoint(needed)


def has_coaching_access(user: Mapping[str, Any] | None, *, public: bool) -> bool:
    """
    Le coaching est-il visible pour ce compte ? Ouvert à tous quand `public` (COACHING_PUBLIC) ;
    sinon seulement aux administrateurs du coaching et aux bêta-testeurs.
    """
    if public:
        return True
    if user is None:
        return False
    return has_any(user, ("coaching",)) or BETA_ROLE in (user.get("admin_roles") or ())
