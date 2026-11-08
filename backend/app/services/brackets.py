"""
Tableaux de compétition : génération du squelette d'une phase, avancement des vainqueurs
et classement des poules. Logique pure, sans accès à la base.

Un match est repéré par ses COORDONNÉES (tableau, poule, ronde, numéro), jamais par des liens
vers d'autres matchs : l'arbre se déduit du format. C'est ce qui permettra à un futur import
(Challonge, start.gg…) d'alimenter les mêmes tables sans rien changer ici.

- élimination directe : tableau « winners », ronde r (1 = premier tour), match n. Le vainqueur
  de (r, n) va en (r+1, ⌈n/2⌉), côté A si n est impair, B sinon.
- double élimination : tableaux « winners », « losers » et « final » (grande finale). Les
  perdants du tableau winners « tombent » dans le tableau losers ; le perdant d'un match du
  tableau losers est éliminé.
- poules : matchs « group » (poule, ronde, numéro), classement déduit des scores.
- championnat : une poule unique (« A »), en aller simple ou aller-retour (les matchs retour
  suivent les matchs aller, côtés inversés).
- format libre : une poule unique (« A ») dont les matchs sont saisis un par un, sans squelette
  généré ; chaque match peut rapporter ses propres points (`win_points`, `loss_points`).

Les emplacements alimentés par un match précédent sont toujours CALCULÉS (jamais saisis) : à
chaque enregistrement, `propagate` les remplit depuis les vainqueurs et les perdants.
"""

from typing import Literal

from app.models.event import NO_TREE_FORMATS, GroupStanding, Match, StandingRow

Slot = Literal["a", "b"]
Target = tuple[str, int, int, Slot]  # (tableau, ronde, numéro, côté)

MAX_PARTICIPANTS = 64
# Points d'une victoire au classement : base de départ, que l'administration ajuste équipe par équipe
# (les manches d'une rencontre ne rapportent pas toujours les mêmes points). Réglage isolé.
POINTS_PER_WIN = 1


class BracketError(ValueError):
    """Génération impossible (effectif non pris en charge…) ; le message est destiné à l'admin."""


def _slot(match_no: int) -> Slot:
    return "a" if match_no % 2 == 1 else "b"


def _seed_order(size: int) -> list[int]:
    """Ordre des têtes de série au premier tour : 1-8, 4-5, 2-7, 3-6 pour 8 (1 et 2 se
    retrouvent en finale, 1 rencontre la plus faible tête de série)."""
    order = [1]
    while len(order) < size:
        total = len(order) * 2 + 1
        order = [seed for s in order for seed in (s, total - s)]
    return order


# --- Avancement des vainqueurs ---


def _targets(fmt: str, k: int, match: Match) -> tuple[Target | None, Target | None]:
    """Où vont le vainqueur et le perdant du match (`k` = nombre de rondes du tableau winners)."""
    r, n = match.round_no, match.match_no
    if fmt == "single_elimination":
        return (("winners", r + 1, (n + 1) // 2, _slot(n)) if r < k else None), None
    if fmt != "double_elimination" or k < 2:
        return None, None
    last_losers_round = 2 * (k - 1)
    if match.bracket == "winners":
        winner: Target = (
            ("winners", r + 1, (n + 1) // 2, _slot(n)) if r < k else ("final", 1, 1, "a")
        )
        # Premier tour : les perdants s'affrontent entre eux ; ensuite chacun « tombe » face
        # au vainqueur de la ronde précédente du tableau losers (côté B).
        loser: Target = (
            ("losers", 1, (n + 1) // 2, _slot(n)) if r == 1 else ("losers", 2 * (r - 1), n, "b")
        )
        return winner, loser
    if match.bracket == "losers":
        if r == last_losers_round:
            return ("final", 1, 1, "b"), None
        # Rondes impaires : les vainqueurs s'affrontent entre eux ; paires : ils accueillent
        # un perdant du tableau winners.
        if r % 2 == 1:
            return ("losers", r + 1, n, "a"), None
        return ("losers", r + 1, (n + 1) // 2, _slot(n)), None
    return None, None


def resolve_winner(match: Match) -> Slot | None:
    """Les scores départagent ; à égalité (ou sans score), le vainqueur désigné à la main."""
    if match.is_bye:
        return "a" if match.a_name else ("b" if match.b_name else None)
    if match.a_score is not None and match.b_score is not None and match.a_score != match.b_score:
        return "a" if match.a_score > match.b_score else "b"
    return match.winner


def propagate(fmt: str, matches: list[Match]) -> list[Match]:
    """
    Copie des matchs où le vainqueur est déterminé et où les emplacements alimentés par un
    match précédent sont recalculés (vidés si le match source n'est pas terminé).
    """
    result = [match.model_copy(deep=True) for match in matches]
    for match in result:
        match.winner = resolve_winner(match)
    if fmt in NO_TREE_FORMATS:
        return result

    by_key = {match.key: match for match in result}
    k = max((m.round_no for m in result if m.bracket == "winners"), default=0)

    def target_match(target: Target) -> Match | None:
        return by_key.get((target[0], None, target[1], target[2]))

    def set_slot(target: Target, name: str | None) -> bool:
        destination = target_match(target)
        if destination is None:
            return False
        field = f"{target[3]}_name"
        if getattr(destination, field) == name:
            return False
        setattr(destination, field, name)
        return True

    for match in result:
        for target in _targets(fmt, k, match):
            if target is not None:
                set_slot(target, None)
    # Les sources précèdent toujours leurs cibles : au plus autant de passes que de matchs,
    # en pratique la profondeur de l'arbre.
    for _ in range(len(result) + 1):
        changed = False
        for match in result:
            match.winner = resolve_winner(match)
            winner_target, loser_target = _targets(fmt, k, match)
            if match.winner is None:
                continue
            winner_name = match.a_name if match.winner == "a" else match.b_name
            loser_name = match.b_name if match.winner == "a" else match.a_name
            if winner_target is not None:
                changed |= set_slot(winner_target, winner_name)
            if loser_target is not None:
                changed |= set_slot(loser_target, loser_name)
        if not changed:
            break
    return result


# --- Classement des poules ---


def standings(
    matches: list[Match], points: dict[tuple[str, str], int] | None = None
) -> list[GroupStanding]:
    """Classement de chaque poule : points, puis victoires, puis moins de défaites. Pas de nul
    (League of Legends n'en a pas) : un match sans vainqueur n'est pas encore joué.

    Chaque match rapporte ses points (`match_points`) : POINTS_PER_WIN au vainqueur et rien au
    perdant, sauf valeurs propres au match (format libre) : l'écart est le `bonus` de la ligne. Un
    total ajusté à la main remplace le calcul (sans bonus) : `points` associe (poule, nom en
    minuscules) aux points ajustés."""
    groups: dict[str, dict[str, StandingRow]] = {}
    earned: dict[tuple[str, str], int] = {}

    def row(group: str, name: str) -> StandingRow:
        rows = groups.setdefault(group, {})
        if name not in rows:
            rows[name] = StandingRow(name=name, wins=0, losses=0)
        return rows[name]

    for match in matches:
        group = match.group_name or ""
        a = row(group, match.a_name) if match.a_name else None
        b = row(group, match.b_name) if match.b_name else None
        winner = resolve_winner(match)
        if a is None or b is None or winner is None:
            continue  # pas encore joué
        won, lost = (a, b) if winner == "a" else (b, a)
        won.wins += 1
        lost.losses += 1
        win_points, loss_points = match_points(match)
        earned[(group, won.name)] = earned.get((group, won.name), 0) + win_points
        earned[(group, lost.name)] = earned.get((group, lost.name), 0) + loss_points

    for group, rows in groups.items():
        for line in rows.values():
            adjusted = (points or {}).get((group, line.name.lower()))
            if adjusted is not None:
                line.points = adjusted
                continue
            line.points = earned.get((group, line.name), 0)
            # Ce que les barèmes particuliers ont rapporté au-delà du point de chaque victoire.
            line.bonus = line.points - line.wins * POINTS_PER_WIN

    def order(r: StandingRow) -> tuple[int, int, int, str]:
        return (-r.points, -r.wins, r.losses, r.name.lower())

    return [
        GroupStanding(group_name=name, rows=sorted(rows.values(), key=order))
        for name, rows in sorted(groups.items())
    ]


def match_points(match: Match) -> tuple[int, int]:
    """Points du vainqueur et du perdant d'un match : les siens s'il en a, sinon POINTS_PER_WIN / 0."""
    win = match.win_points if match.win_points is not None else POINTS_PER_WIN
    return win, match.loss_points if match.loss_points is not None else 0


def apply_points(group: str, row: StandingRow, points: dict[tuple[str, str], int] | None) -> int:
    """Points d'une ligne d'un classement saisi à la main : la valeur ajustée si elle existe,
    sinon ceux des victoires."""
    adjusted = (points or {}).get((group, row.name.lower()))
    return adjusted if adjusted is not None else row.wins * POINTS_PER_WIN


# --- Génération du squelette d'une phase ---


def _single(participants: list[str]) -> list[Match]:
    n = len(participants)
    size = 1 << (n - 1).bit_length()
    rounds = size.bit_length() - 1
    order = _seed_order(size)
    matches: list[Match] = []
    for i in range(size // 2):
        a_seed, b_seed = order[2 * i], order[2 * i + 1]
        a = participants[a_seed - 1] if a_seed <= n else None
        b = participants[b_seed - 1] if b_seed <= n else None
        matches.append(
            Match(
                bracket="winners",
                round_no=1,
                match_no=i + 1,
                a_name=a,
                b_name=b,
                is_bye=a is None or b is None,
            )
        )
    for r in range(2, rounds + 1):
        matches.extend(
            Match(bracket="winners", round_no=r, match_no=i + 1) for i in range(size >> r)
        )
    return matches


def _double(participants: list[str]) -> list[Match]:
    n = len(participants)
    if n < 4 or n & (n - 1):
        raise BracketError("Double élimination : 4, 8, 16, 32 ou 64 participants exactement.")
    k = n.bit_length() - 1
    matches = _single(participants)  # tableau winners, sans exempts (effectif binaire)
    for r in range(1, 2 * (k - 1) + 1):
        count = 1 << (k - 1 - (r + 1) // 2)
        matches.extend(Match(bracket="losers", round_no=r, match_no=i + 1) for i in range(count))
    matches.append(Match(bracket="final", round_no=1, match_no=1))
    return matches


def _circle_pairings(teams: list[str]) -> list[list[tuple[str, str]]]:
    """Toutes les rencontres d'une poule, ronde par ronde (méthode du cercle)."""
    slots: list[str | None] = list(teams)
    if len(slots) % 2:
        slots.append(None)  # repos à tour de rôle
    size = len(slots)
    rounds: list[list[tuple[str, str]]] = []
    for _ in range(size - 1):
        pairs = [(slots[i], slots[size - 1 - i]) for i in range(size // 2)]
        rounds.append([(a, b) for a, b in pairs if a is not None and b is not None])
        slots = [slots[0], slots[-1], *slots[1:-1]]
    return rounds


def _round_robin(participants: list[str], groups: int, legs: int = 1) -> list[Match]:
    if len(participants) < 2 * groups:
        raise BracketError("Poules : il faut au moins 2 participants par poule.")
    members: list[list[str]] = [[] for _ in range(groups)]
    for index, name in enumerate(participants):  # « serpentin » : 1-2-2-1-1-2…
        row, column = divmod(index, groups)
        members[column if row % 2 == 0 else groups - 1 - column].append(name)
    matches: list[Match] = []
    for group_index, teams in enumerate(members):
        group = chr(ord("A") + group_index)
        legs_pairings = _circle_pairings(teams)
        if legs == 2:  # retour : mêmes rencontres, côtés inversés, après tous les matchs aller
            legs_pairings = legs_pairings + [[(b, a) for a, b in pairs] for pairs in legs_pairings]
        for round_no, pairs in enumerate(legs_pairings, start=1):
            for match_no, (a, b) in enumerate(pairs, start=1):
                matches.append(
                    Match(
                        bracket="group",
                        group_name=group,
                        round_no=round_no,
                        match_no=match_no,
                        a_name=a,
                        b_name=b,
                    )
                )
    return matches


def generate(fmt: str, participants: list[str], groups: int = 1, legs: int = 1) -> list[Match]:
    """
    Squelette d'une phase à partir des participants, classés par tête de série (le premier est
    la tête de série n° 1). Lève `BracketError` si l'effectif n'est pas pris en charge.
    """
    if not 2 <= len(participants) <= MAX_PARTICIPANTS:
        raise BracketError(f"Entre 2 et {MAX_PARTICIPANTS} participants.")
    if fmt == "single_elimination":
        matches = _single(participants)
    elif fmt == "double_elimination":
        matches = _double(participants)
    elif fmt == "round_robin":
        matches = _round_robin(participants, groups, legs)
    elif fmt == "league":
        matches = _round_robin(participants, 1, legs)
    elif fmt == "free":
        raise BracketError("Format libre : les matchs s'ajoutent un par un, sans tableau généré.")
    else:
        raise BracketError(f"Format inconnu : {fmt}")
    return propagate(fmt, matches)
