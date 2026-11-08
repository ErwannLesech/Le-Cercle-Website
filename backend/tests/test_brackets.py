import random
from collections import Counter

import pytest

from app.models.event import Match
from app.services import brackets
from app.services.brackets import BracketError, generate, propagate, resolve_winner, standings

TEAMS = [f"T{i}" for i in range(1, 65)]


def find(matches: list[Match], bracket: str, round_no: int, match_no: int) -> Match:
    return next(
        m for m in matches if (m.bracket, m.round_no, m.match_no) == (bracket, round_no, match_no)
    )


def play(matches: list[Match], fmt: str, rng: random.Random) -> list[Match]:
    """Joue tout le tableau dans l'ordre : chaque match reçoit un score aléatoire, puis on
    repasse par `propagate` comme le fait un enregistrement."""
    for _ in range(len(matches) + 1):
        pending = [m for m in matches if m.a_name and m.b_name and m.winner is None]
        if not pending:
            break
        match = pending[0]
        if rng.random() < 0.5:
            match.a_score, match.b_score = 2, rng.choice([0, 1])
        else:
            match.a_score, match.b_score = rng.choice([0, 1]), 2
        matches = propagate(fmt, matches)
    return matches


# --- Élimination directe ---


def test_ordre_des_tetes_de_serie() -> None:
    assert brackets._seed_order(8) == [1, 8, 4, 5, 2, 7, 3, 6]
    assert brackets._seed_order(2) == [1, 2]


def test_elimination_directe_de_8_a_la_bonne_forme() -> None:
    matches = generate("single_elimination", TEAMS[:8])
    assert Counter(m.round_no for m in matches) == {1: 4, 2: 2, 3: 1}
    first = find(matches, "winners", 1, 1)
    assert (first.a_name, first.b_name) == ("T1", "T8")
    assert (find(matches, "winners", 1, 2).a_name, find(matches, "winners", 1, 2).b_name) == (
        "T4",
        "T5",
    )
    assert not any(m.is_bye for m in matches)


def test_effectif_non_binaire_donne_des_exempts_qui_avancent() -> None:
    matches = generate("single_elimination", TEAMS[:5])  # tableau de 8 : 3 exempts
    byes = [m for m in matches if m.is_bye]
    assert len(byes) == 3
    assert all(m.winner == "a" and m.b_name is None for m in byes)
    # T1, T2 et T3 (têtes de série) sont déjà au deuxième tour.
    round_two = [m for m in matches if m.round_no == 2]
    names = {m.a_name for m in round_two} | {m.b_name for m in round_two}
    assert {"T1", "T2", "T3"} <= names


def test_le_vainqueur_avance_et_un_score_modifie_est_repris() -> None:
    matches = generate("single_elimination", TEAMS[:4])
    find(matches, "winners", 1, 1).a_score, find(matches, "winners", 1, 1).b_score = 2, 0
    find(matches, "winners", 1, 2).a_score, find(matches, "winners", 1, 2).b_score = 0, 2
    matches = propagate("single_elimination", matches)
    final = find(matches, "winners", 2, 1)
    assert (final.a_name, final.b_name) == ("T1", "T3")  # T1 bat T4, T3 bat T2

    # Correction d'un score : la finale se met à jour, sans doublon.
    find(matches, "winners", 1, 2).a_score, find(matches, "winners", 1, 2).b_score = 2, 1
    matches = propagate("single_elimination", matches)
    assert find(matches, "winners", 2, 1).b_name == "T2"

    # Un match qui n'a plus de résultat (scores ET vainqueur effacés, comme le fait l'éditeur
    # quand on vide un score) vide l'emplacement qu'il alimentait.
    cleared = find(matches, "winners", 1, 1)
    cleared.a_score = cleared.b_score = cleared.winner = None
    matches = propagate("single_elimination", matches)
    assert find(matches, "winners", 2, 1).a_name is None


def test_un_tournoi_complet_a_un_seul_vainqueur() -> None:
    rng = random.Random(7)
    for n in (2, 3, 6, 8, 13, 16, 32, 64):
        matches = play(generate("single_elimination", TEAMS[:n]), "single_elimination", rng)
        last = max(m.round_no for m in matches)
        final = find(matches, "winners", last, 1)
        assert final.winner is not None, n
        played = [m for m in matches if not m.is_bye]
        assert len(played) == n - 1, n  # n - 1 matchs joués, comme tout tableau à élimination


# --- Double élimination ---


def test_double_elimination_de_8_a_la_bonne_forme() -> None:
    matches = generate("double_elimination", TEAMS[:8])
    winners = Counter(m.round_no for m in matches if m.bracket == "winners")
    losers = Counter(m.round_no for m in matches if m.bracket == "losers")
    assert winners == {1: 4, 2: 2, 3: 1}
    assert losers == {1: 2, 2: 2, 3: 1, 4: 1}
    assert len([m for m in matches if m.bracket == "final"]) == 1


@pytest.mark.parametrize("n", [4, 8, 16, 32])
def test_double_elimination_chaque_equipe_est_eliminee_apres_deux_defaites(n: int) -> None:
    for seed in range(5):
        rng = random.Random(seed)
        matches = play(generate("double_elimination", TEAMS[:n]), "double_elimination", rng)
        assert all(m.winner is not None for m in matches), (n, seed)
        assert len(matches) == 2 * n - 2  # n-1 (winners) + n-2 (losers) + 1 (finale)
        losses: Counter[str] = Counter()
        for m in matches:
            loser = m.b_name if m.winner == "a" else m.a_name
            assert loser is not None
            losses[loser] += 1
        assert max(losses.values()) <= 2
        assert sum(1 for t in TEAMS[:n] if losses[t] == 2) >= n - 2  # tous sauf finalistes


def test_grande_finale_opposant_les_finalistes_des_deux_tableaux() -> None:
    matches = generate("double_elimination", TEAMS[:4])
    for match_key in (("winners", 1, 1), ("winners", 1, 2)):
        m = find(matches, *match_key)
        m.a_score, m.b_score = 2, 0
    matches = propagate("double_elimination", matches)
    assert (find(matches, "losers", 1, 1).a_name, find(matches, "losers", 1, 1).b_name) == (
        "T4",
        "T3",
    )
    winners_final = find(matches, "winners", 2, 1)
    winners_final.a_score, winners_final.b_score = 2, 1
    matches = propagate("double_elimination", matches)
    # Le perdant de la finale des winners rejoint la finale des losers (côté B).
    assert find(matches, "losers", 2, 1).b_name == "T2"
    assert find(matches, "final", 1, 1).a_name == "T1"


@pytest.mark.parametrize("n", [3, 5, 6, 12])
def test_double_elimination_refuse_un_effectif_non_binaire(n: int) -> None:
    with pytest.raises(BracketError, match="Double élimination"):
        generate("double_elimination", TEAMS[:n])


# --- Poules ---


def test_poule_unique_de_4_chaque_equipe_en_rencontre_chaque_autre_une_fois() -> None:
    matches = generate("round_robin", TEAMS[:4])
    assert len(matches) == 6 and {m.round_no for m in matches} == {1, 2, 3}
    pairs = {frozenset((m.a_name, m.b_name)) for m in matches}
    assert len(pairs) == 6
    # Nulle équipe ne joue deux fois dans la même ronde.
    for round_no in (1, 2, 3):
        names = [n for m in matches if m.round_no == round_no for n in (m.a_name, m.b_name)]
        assert len(names) == len(set(names))


def test_poules_repartition_en_serpentin_et_effectif_impair() -> None:
    matches = generate("round_robin", TEAMS[:8], groups=2)
    assert len(matches) == 12
    groups: dict[str, set[str]] = {}
    for m in matches:
        groups.setdefault(m.group_name or "", set()).update({m.a_name or "", m.b_name or ""})
    assert groups["A"] == {"T1", "T4", "T5", "T8"} and groups["B"] == {"T2", "T3", "T6", "T7"}
    assert len(generate("round_robin", TEAMS[:5])) == 10  # 5 équipes : 10 rencontres


def test_poules_refusees_si_trop_peu_de_participants() -> None:
    with pytest.raises(BracketError, match="2 participants par poule"):
        generate("round_robin", TEAMS[:5], groups=3)


def test_classement_des_poules() -> None:
    matches = generate("round_robin", ["Alpha", "Bravo", "Charlie"])
    scores = {
        ("Alpha", "Bravo"): (2, 0),
        ("Alpha", "Charlie"): (1, 2),
        ("Bravo", "Charlie"): (0, 2),
    }
    for m in matches:
        pair = (m.a_name, m.b_name)
        reverse = (m.b_name, m.a_name)
        if pair in scores:
            m.a_score, m.b_score = scores[pair]
        else:
            m.b_score, m.a_score = scores[reverse]
    matches = propagate("round_robin", matches)
    [table] = standings(matches)
    assert table.group_name == "A"
    rows = {r.name: r for r in table.rows}
    assert (rows["Alpha"].wins, rows["Alpha"].losses) == (1, 1)
    assert (rows["Charlie"].wins, rows["Charlie"].losses) == (2, 0)
    assert (rows["Bravo"].wins, rows["Bravo"].losses) == (0, 2)
    assert [r.name for r in table.rows] == ["Charlie", "Alpha", "Bravo"]


def test_match_non_joue_ne_compte_pas_au_classement() -> None:
    matches = generate("round_robin", ["Alpha", "Bravo"])
    matches[0].a_score = matches[0].b_score = 1  # égalité sans vainqueur désigné : pas joué
    [table] = standings(matches)
    assert {r.name: (r.wins, r.losses) for r in table.rows} == {"Alpha": (0, 0), "Bravo": (0, 0)}


# --- Vainqueur d'un match ---


def test_les_scores_priment_sur_le_vainqueur_designe() -> None:
    match = Match(round_no=1, match_no=1, a_name="A", b_name="B", a_score=3, b_score=1, winner="b")
    assert resolve_winner(match) == "a"


def test_a_egalite_le_vainqueur_designe_departage() -> None:
    match = Match(round_no=1, match_no=1, a_name="A", b_name="B", a_score=1, b_score=1, winner="b")
    assert resolve_winner(match) == "b"
    match.winner = None
    assert resolve_winner(match) is None


def test_forfait_sans_score() -> None:
    match = Match(round_no=1, match_no=1, a_name="A", b_name="B", winner="a")
    assert resolve_winner(match) == "a"


def test_effectif_hors_limites() -> None:
    with pytest.raises(BracketError):
        generate("single_elimination", TEAMS[:1])
    with pytest.raises(BracketError):
        generate("single_elimination", [f"E{i}" for i in range(70)])


def test_championnat_aller_retour() -> None:
    matches = generate("league", TEAMS[:4], legs=2)
    assert len(matches) == 12  # 4 équipes : 6 rencontres à l'aller, 6 au retour
    assert {m.group_name for m in matches} == {"A"}
    assert max(m.round_no for m in matches) == 6
    aller = {(m.a_name, m.b_name) for m in matches if m.round_no <= 3}
    retour = {(m.b_name, m.a_name) for m in matches if m.round_no > 3}
    assert aller == retour


def test_championnat_aller_simple_et_poules_aller_retour() -> None:
    assert len(generate("league", TEAMS[:5])) == 10
    assert len(generate("round_robin", TEAMS[:8], groups=2, legs=2)) == 24


# --- Points au classement ---


def _two_wins_one_loss() -> list[Match]:
    """Alpha bat Bravo 2-0 et Charlie 2-1 ; Bravo bat Charlie 2-1."""
    return propagate(
        "round_robin",
        [
            Match(
                bracket="group",
                group_name="A",
                round_no=1,
                match_no=1,
                a_name="Alpha",
                b_name="Bravo",
                a_score=2,
                b_score=0,
            ),
            Match(
                bracket="group",
                group_name="A",
                round_no=2,
                match_no=1,
                a_name="Alpha",
                b_name="Charlie",
                a_score=2,
                b_score=1,
            ),
            Match(
                bracket="group",
                group_name="A",
                round_no=3,
                match_no=1,
                a_name="Bravo",
                b_name="Charlie",
                a_score=2,
                b_score=1,
            ),
        ],
    )


def test_points_par_defaut_un_par_victoire() -> None:
    [table] = standings(_two_wins_one_loss())
    assert [(r.name, r.points) for r in table.rows] == [("Alpha", 2), ("Bravo", 1), ("Charlie", 0)]


def test_points_ajustes_a_la_main_remplacent_et_reordonnent() -> None:
    # Les victoires d'Alpha ne rapportent pas autant que le 2-0 de Bravo l'aurait voulu : on corrige à la main.
    adjusted = {("A", "alpha"): 3, ("A", "bravo"): 5}
    [table] = standings(_two_wins_one_loss(), adjusted)
    assert [(r.name, r.points, r.wins) for r in table.rows] == [
        ("Bravo", 5, 1),
        ("Alpha", 3, 2),
        ("Charlie", 0, 0),
    ]


def test_points_egaux_departages_par_les_victoires() -> None:
    adjusted = {("A", "alpha"): 4, ("A", "bravo"): 4}
    [table] = standings(_two_wins_one_loss(), adjusted)
    assert [r.name for r in table.rows][:2] == ["Alpha", "Bravo"]  # 2 victoires contre 1


# --- Format libre ---


def test_un_match_peut_rapporter_ses_propres_points() -> None:
    # Le dernier qui bat le premier gagne 2 points ; un perdant peut aussi en recevoir un.
    matches = _two_wins_one_loss()
    matches[1].win_points, matches[1].loss_points = 3, 1
    [table] = standings(matches)
    # Alpha : 1 + 3 ; Charlie : 0 + 1 (défaite à 1 point) ; Bravo : 1 (victoire normale).
    assert [(r.name, r.points) for r in table.rows] == [("Alpha", 4), ("Bravo", 1), ("Charlie", 1)]
    # Le bonus : ce qui dépasse le point de chaque victoire.
    assert [(r.name, r.bonus) for r in table.rows] == [("Alpha", 2), ("Bravo", 0), ("Charlie", 1)]


def test_pas_de_bonus_sans_bareme_particulier_ni_pour_un_total_ajuste() -> None:
    matches = _two_wins_one_loss()
    matches[1].win_points = 3
    [table] = standings(matches, {("A", "alpha"): 10})
    assert {r.name: (r.points, r.bonus) for r in table.rows} == {
        "Alpha": (10, 0),
        "Bravo": (1, 0),
        "Charlie": (0, 0),
    }


def test_format_libre_sans_tableau_genere_ni_propagation() -> None:
    with pytest.raises(BracketError):
        generate("free", TEAMS[:4])
    match = Match(bracket="group", group_name="A", round_no=1, match_no=1, a_name="A", b_name="B")
    match.a_score, match.b_score = 1, 0
    [result] = propagate("free", [match])
    assert result.winner == "a"
