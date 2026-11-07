from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.db.schema import TABLES
from app.models.event import (
    EVENT_TYPES,
    STAGE_FORMATS,
    BracketRequest,
    EventIn,
    Match,
    PropagateRequest,
    Result,
    StageIn,
)

START = datetime(2026, 10, 3, 19, 0, tzinfo=UTC)


def event(**overrides: object) -> EventIn:
    return EventIn(**{"title": "Cercle Open", "starts_at": START, **overrides})  # type: ignore[arg-type]


def test_fiche_minimale_valide_avec_valeurs_par_defaut() -> None:
    e = event(title="  Cercle Open  ")
    assert e.title == "Cercle Open"
    assert (e.type, e.is_published, e.is_cancelled) == ("tournament", False, False)
    assert e.stages == [] and e.results == [] and e.images == []


def test_textes_vides_deviennent_none() -> None:
    e = event(summary="  ", title_en=" Open ", game="", location=" En ligne ")
    assert (e.summary, e.title_en, e.game, e.location) == (None, "Open", None, "En ligne")


def test_titre_obligatoire() -> None:
    with pytest.raises(ValidationError, match="titre"):
        event(title="   ")


def test_dates_avec_fuseau_et_fin_apres_debut() -> None:
    with pytest.raises(ValidationError, match="fuseau"):
        event(
            starts_at=datetime.fromisoformat("2026-10-03T19:00:00")
        )  # sans fuseau, volontairement
    with pytest.raises(ValidationError, match="fin"):
        event(ends_at=START - timedelta(hours=1))
    assert event(ends_at=START + timedelta(days=2)).ends_at is not None


def test_lien_d_inscription_ignore_sans_statut_d_inscription() -> None:
    assert event(registration_url="https://discord.gg/x").registration_url is None
    e = event(registration_status="open", registration_url="https://discord.gg/x")
    assert e.registration_url == "https://discord.gg/x"


@pytest.mark.parametrize("field", ["registration_url", "stream_url", "bracket_url"])
def test_liens_uniquement_http(field: str) -> None:
    with pytest.raises(ValidationError, match="http"):
        event(registration_status="open", **{field: "javascript:alert(1)"})


def test_type_inconnu_et_slug_invalide_refuses() -> None:
    with pytest.raises(ValidationError):
        event(type="gala")
    with pytest.raises(ValidationError, match="minuscules"):
        event(slug="Pas Valide")


def test_visuel_importe_ou_lien_http_seulement() -> None:
    assert event(images=[{"url": "https://cdn.example/a.png"}]).images[0].caption is None
    with pytest.raises(ValidationError, match="http"):
        event(images=[{"url": "javascript:alert(1)"}])
    with pytest.raises(ValidationError):
        event(images=[{"url": "  "}])


def test_phase_refuse_un_match_d_un_autre_format() -> None:
    with pytest.raises(ValidationError, match="n'existe pas"):
        StageIn(
            name="Playoffs",
            format="single_elimination",
            matches=[Match(bracket="losers", round_no=1, match_no=1)],
        )


def test_phase_refuse_deux_matchs_a_la_meme_place() -> None:
    twin = Match(round_no=1, match_no=1)
    with pytest.raises(ValidationError, match="même place"):
        StageIn(name="Playoffs", format="single_elimination", matches=[twin, twin])


def test_match_de_poule_doit_nommer_sa_poule() -> None:
    with pytest.raises(ValidationError, match="poule"):
        StageIn(
            name="Poules",
            format="round_robin",
            matches=[Match(bracket="group", round_no=1, match_no=1)],
        )


def test_generation_refuse_des_noms_en_double_ou_trop_peu_de_participants() -> None:
    with pytest.raises(ValidationError, match="même nom"):
        BracketRequest(format="single_elimination", participants=["A", "a"])
    with pytest.raises(ValidationError, match="au moins 2"):
        BracketRequest(format="single_elimination", participants=["A", "  "])
    assert BracketRequest(format="round_robin", participants=[" A ", "B"]).participants == [
        "A",
        "B",
    ]


def test_listes_du_modele_alignees_sur_la_base() -> None:
    def allowed(table: str, column: str) -> list[str]:
        check = dict(TABLES[table])[column]
        inside = check.split(" IN (")[1].split(")")[0]
        return inside.replace("'", "").split(", ")

    assert allowed("events", "type") == list(EVENT_TYPES)
    assert allowed("event_stages", "format") == list(STAGE_FORMATS)


def test_plage_de_places() -> None:
    quarts = Result(place=5, place_to=8, name="Kaelis")
    assert (quarts.place, quarts.place_to) == (5, 8)
    assert Result(place=5, place_to=5, name="Kaelis").place_to is None  # « 5 à 5 » = la 5e place
    assert Result(place=1, name="Nova").place_to is None
    with pytest.raises(ValidationError, match="plage"):
        Result(place=5, place_to=4, name="Kaelis")


def test_recalcul_refuse_un_match_d_un_autre_format() -> None:
    with pytest.raises(ValidationError, match="n'existe pas"):
        PropagateRequest(
            format="single_elimination", matches=[Match(bracket="final", round_no=1, match_no=1)]
        )
    with pytest.raises(ValidationError, match="même place"):
        twin = Match(round_no=1, match_no=1)
        PropagateRequest(format="single_elimination", matches=[twin, twin])


def test_classement_saisi_a_la_main() -> None:
    row = {"name": "Kaelis", "wins": 5, "losses": 2}
    stage = StageIn(
        name="Championnat", format="league", manual_standings=[{"group_name": "A", "rows": [row]}]
    )
    assert stage.manual_standings[0].rows[0].wins == 5
    with pytest.raises(ValueError):
        StageIn(
            name="Playoffs",
            format="single_elimination",
            manual_standings=[{"group_name": "A", "rows": [row]}],
        )
    with pytest.raises(ValueError):
        StageIn(
            name="Ligue", format="league", manual_standings=[{"group_name": "B", "rows": [row]}]
        )


def _free(**overrides: object) -> dict[str, object]:
    matches = [{"round_no": 1, "match_no": 1, "a_name": "Alpha", "b_name": "Bravo"}]
    return {"name": "Phase retour", "format": "free", "matches": matches, **overrides}


def test_format_libre_une_poule_unique_et_des_points_par_match() -> None:
    stage = StageIn(**_free(matches=[{"round_no": 2, "match_no": 1, "win_points": 2}]))  # type: ignore[arg-type]
    [match] = stage.matches
    assert (match.bracket, match.group_name, match.win_points, match.loss_points) == (
        "group",
        "A",
        2,
        None,
    )
    with pytest.raises(ValidationError):
        StageIn(**_free(matches=[{"round_no": 1, "match_no": 1, "win_points": 500}]))  # type: ignore[arg-type]


def test_format_libre_compte_pour_un_championnat_place_avant_lui() -> None:
    league = {"name": "Phase aller", "format": "league"}
    e = event(stages=[league, _free(counts_toward=0)])
    assert e.stages[1].counts_toward == 0
    # Pas de championnat avant lui, ou cible qui n'est pas un championnat : refusé.
    with pytest.raises(ValidationError):
        event(stages=[_free(counts_toward=1), league])
    with pytest.raises(ValidationError):
        event(stages=[{"name": "Playoffs", "format": "single_elimination"}, _free(counts_toward=0)])
    # Seul un format libre alimente un autre classement.
    with pytest.raises(ValidationError):
        StageIn(name="Ligue", format="league", counts_toward=0)
