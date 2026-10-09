"""Points d'un joueur au podium d'équipes : Master 0 LP est le zéro, tout ce qui est dessous est négatif."""

import pytest

from app.services.riot_accounts import team_points


@pytest.mark.parametrize(
    ("tier", "division", "lp", "expected"),
    [
        ("MASTER", "I", 0, 0),
        ("MASTER", "I", 120, 120),
        ("GRANDMASTER", "I", 450, 450),
        ("CHALLENGER", "I", 900, 900),
        ("DIAMOND", "I", 10, -90),
        ("DIAMOND", "I", 99, -1),
        ("DIAMOND", "IV", 0, -400),
        ("EMERALD", "I", 90, -410),
        ("EMERALD", "IV", 0, -800),
        ("GOLD", "II", 50, -1350),
    ],
)
def test_points_relatifs_a_master(tier: str, division: str, lp: int, expected: int) -> None:
    assert team_points(tier, division, lp) == expected
