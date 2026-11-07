"""
Règlement et planning d'un événement (PostgreSQL requis, cf. TEST_DATABASE_URL) : texte et lien du
règlement, matchs datés (format, reporté, forfait), logos des équipes (reconnues par leur nom
ou saisis pour l'événement) et prochains matchs servis aux listes publiques.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.services import media

from .conftest import ADMIN_ID, requires_postgres, sign_in

pytestmark = requires_postgres

NOW = datetime.now(UTC)
LOGO = "d" * 32  # nom d'un logo importé (32 caractères hexadécimaux)


def when(**delta: float) -> str:
    return (NOW + timedelta(**delta)).isoformat()


def match(round_no: int, number: int, a: str, b: str, **extra: Any) -> dict[str, Any]:
    return {
        "bracket": "group",
        "group_name": "A",
        "round_no": round_no,
        "match_no": number,
        "a_name": a,
        "b_name": b,
        **extra,
    }


def league(matches: list[dict[str, Any]]) -> dict[str, Any]:
    return {"name": "Championnat", "format": "league", "matches": matches}


def payload(**overrides: object) -> dict[str, object]:
    return {
        "title": "Ligue du Cercle",
        "starts_at": when(days=-1),
        "is_published": True,
        **overrides,
    }


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def create(admin: TestClient, **overrides: object) -> dict[str, Any]:
    response = admin.post("/api/admin/events", json=payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def detail(client: TestClient, slug: str) -> dict[str, Any]:
    response = client.get(f"/api/events/{slug}")
    assert response.status_code == 200, response.text
    return response.json()


def test_reglement_texte_et_lien_servis_au_public(admin: TestClient) -> None:
    created = create(
        admin,
        rules="## Article 1\n\nCinq joueurs par équipe.",
        rules_en="## Article 1",
        rules_url="https://docs.google.com/document/d/abc/edit",
    )
    event = detail(admin, created["slug"])
    assert event["rules"].startswith("## Article 1")
    assert event["rules_en"] == "## Article 1"
    assert event["rules_url"] == "https://docs.google.com/document/d/abc/edit"

    bare = create(admin, title="Sans règlement")
    event = detail(admin, bare["slug"])
    assert (event["rules"], event["rules_en"], event["rules_url"]) == (None, None, None)


def test_lien_de_reglement_doit_etre_une_adresse_web(admin: TestClient) -> None:
    refused = admin.post("/api/admin/events", json=payload(rules_url="javascript:alert(1)"))
    assert refused.status_code == 422


def test_match_garde_horaire_format_et_statut(admin: TestClient) -> None:
    kickoff = when(days=2)
    created = create(
        admin,
        stages=[
            league(
                [
                    match(1, 1, "Alpha", "Bravo", starts_at=kickoff, best_of=3),
                    match(1, 2, "Charlie", "Delta", status="postponed"),
                    match(
                        2,
                        1,
                        "Alpha",
                        "Charlie",
                        starts_at=when(days=3),
                        status="forfeit",
                        winner="a",
                    ),
                ]
            )
        ],
    )
    matches = detail(admin, created["slug"])["stages"][0]["matches"]
    first, postponed, forfeit = matches
    assert datetime.fromisoformat(first["starts_at"]) == datetime.fromisoformat(kickoff)
    assert first["best_of"] == 3 and first["status"] is None
    assert postponed["starts_at"] is None and postponed["status"] == "postponed"
    assert forfeit["status"] == "forfeit" and forfeit["winner"] == "a"


def test_planning_invalide_refuse(admin: TestClient) -> None:
    def refused(**extra: Any) -> int:
        stage = league([match(1, 1, "Alpha", "Bravo", **extra)])
        return admin.post("/api/admin/events", json=payload(stages=[stage])).status_code

    assert refused(best_of=2) == 422
    assert refused(status="annule") == 422
    assert refused(starts_at="2026-10-16T19:00:00") == 422  # sans fuseau horaire
    assert refused(status="forfeit") == 422  # un forfait désigne le vainqueur
    assert refused(status="forfeit", winner="b") == 201


def test_forfait_se_compte_au_classement(admin: TestClient) -> None:
    created = create(
        admin,
        stages=[league([match(1, 1, "Alpha", "Bravo", status="forfeit", winner="b")])],
    )
    standings = detail(admin, created["slug"])["stages"][0]["standings"][0]["rows"]
    assert [(row["name"], row["wins"], row["losses"]) for row in standings] == [
        ("Bravo", 1, 0),
        ("Alpha", 0, 1),
    ]


def test_equipe_du_cercle_reconnue_par_son_nom_et_logo_externe_saisi(admin: TestClient) -> None:
    team = admin.post(
        "/api/admin/teams",
        json={
            "name": "Le Cercle Alpha",
            "logo_url": "/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp",
        },
    )
    assert team.status_code == 201, team.text
    created = create(
        admin,
        stages=[league([match(1, 1, "le cercle alpha", "Vexalis")])],
        participants=[
            {"name": "Vexalis", "logo_url": "/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp"}
        ],
    )
    teams = {t["name"]: t for t in detail(admin, created["slug"])["teams"]}
    # Casse indifférente : l'équipe interne donne son logo et sa fiche.
    assert teams["le cercle alpha"]["logo_url"] == "/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp"
    assert teams["le cercle alpha"]["team_slug"] == team.json()["slug"]
    # Équipe externe : logo de l'événement, pas de fiche.
    assert teams["Vexalis"]["logo_url"] == "/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp"
    assert teams["Vexalis"]["team_slug"] is None

    # La saisie de l'éditeur ne contient que les logos saisis, pas les équipes reconnues.
    admin_view = admin.get(f"/api/admin/events/{created['id']}").json()
    assert admin_view["participants"] == [
        {"name": "Vexalis", "logo_url": "/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp"}
    ]


def test_logo_de_l_evenement_prime_sur_celui_de_l_equipe(admin: TestClient) -> None:
    admin.post(
        "/api/admin/teams",
        json={"name": "Alpha", "logo_url": "/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp"},
    )
    created = create(
        admin,
        stages=[league([match(1, 1, "Alpha", "Bravo")])],
        participants=[
            {"name": "ALPHA", "logo_url": "/media/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.webp"}
        ],
    )
    teams = {t["name"].lower(): t for t in detail(admin, created["slug"])["teams"]}
    assert teams["alpha"]["logo_url"] == "/media/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.webp"


def test_participants_en_double_refuses(admin: TestClient) -> None:
    refused = admin.post(
        "/api/admin/events",
        json=payload(participants=[{"name": "Alpha"}, {"name": "alpha"}]),
    )
    assert refused.status_code == 422


def test_prochains_matchs_des_competitions_en_cours(admin: TestClient) -> None:
    created = create(
        admin,
        starts_at=when(days=-7),
        ends_at=when(days=30),
        stages=[
            league(
                [
                    match(1, 1, "Alpha", "Bravo", starts_at=when(days=-2), a_score=2, b_score=0),
                    match(2, 1, "Alpha", "Charlie", starts_at=when(hours=-1)),  # en cours
                    match(2, 2, "Bravo", "Delta", starts_at=when(days=1), best_of=3),
                    match(3, 1, "Alpha", "Delta", starts_at=when(days=2)),
                    match(3, 2, "Bravo", "Charlie", starts_at=when(days=3)),
                    match(4, 1, "Charlie", "Alpha", starts_at=when(days=4)),
                    match(4, 2, "Delta", "Bravo", starts_at=when(days=5)),
                    match(5, 1, "Charlie", "Delta", status="postponed", starts_at=when(days=4)),
                    match(5, 2, "Alpha", "Bravo"),  # pas encore planifié
                ]
            )
        ],
    )
    items = admin.get("/api/events", params={"phase": "ongoing"}).json()["items"]
    upcoming = next(e for e in items if e["slug"] == created["slug"])["next_matches"]
    # Le match joué, le reporté et le non planifié sont écartés ; cinq au plus, par date.
    assert [(m["a_name"], m["b_name"]) for m in upcoming] == [
        ("Alpha", "Charlie"),
        ("Bravo", "Delta"),
        ("Alpha", "Delta"),
        ("Bravo", "Charlie"),
        ("Charlie", "Alpha"),
    ]
    assert upcoming[1]["best_of"] == 3


def test_prochains_matchs_absents_des_evenements_termines_et_annules(admin: TestClient) -> None:
    stages = [league([match(1, 1, "Alpha", "Bravo", starts_at=when(days=2))])]
    create(admin, title="Annulé", is_cancelled=True, ends_at=when(days=30), stages=stages)
    create(admin, title="Passé", starts_at=when(days=-9), ends_at=when(days=-8), stages=stages)
    items = admin.get("/api/events").json()["items"]
    assert items and all(e["next_matches"] == [] for e in items)


def test_prochains_matchs_utilisent_le_logo_de_l_equipe(admin: TestClient) -> None:
    admin.post(
        "/api/admin/teams",
        json={"name": "Alpha", "logo_url": "/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp"},
    )
    create(
        admin,
        ends_at=when(days=30),
        stages=[league([match(1, 1, "Alpha", "Bravo", starts_at=when(days=1))])],
        participants=[
            {"name": "Bravo", "logo_url": "/media/cccccccccccccccccccccccccccccccc.webp"}
        ],
    )
    upcoming = admin.get("/api/events").json()["items"][0]["next_matches"][0]
    assert upcoming["a_logo_url"] == "/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp"
    assert upcoming["b_logo_url"] == "/media/cccccccccccccccccccccccccccccccc.webp"


def test_planning_et_reglement_journalises(admin: TestClient) -> None:
    created = create(admin, stages=[league([match(1, 1, "Alpha", "Bravo")])])
    body = payload(
        rules="Règlement v1",
        stages=[league([match(1, 1, "Alpha", "Bravo", starts_at=when(days=1), best_of=3)])],
        participants=[
            {"name": "Bravo", "logo_url": "/media/cccccccccccccccccccccccccccccccc.webp"}
        ],
    )
    assert admin.put(f"/api/admin/events/{created['id']}", json=body).status_code == 200
    entries = admin.get("/api/admin/audit").json()
    text = str(entries)
    assert "Règlement v1" in text and "BO3" in text and "cccccccccccccccccccccccccccccccc" in text


def test_couleur_de_l_equipe_du_cercle_servie_au_planning(admin: TestClient) -> None:
    admin.post("/api/admin/teams", json={"name": "Alpha", "color": "#8c1f28"})
    created = create(
        admin,
        ends_at=when(days=30),
        stages=[league([match(1, 1, "Alpha", "Bravo", starts_at=when(days=1))])],
    )
    teams = {t["name"]: t for t in detail(admin, created["slug"])["teams"]}
    assert teams["Alpha"]["color"] == "#8c1f28" and teams["Bravo"]["color"] is None
    upcoming = admin.get("/api/events").json()["items"][0]["next_matches"][0]
    assert (upcoming["a_color"], upcoming["b_color"]) == ("#8c1f28", None)


def test_couleur_d_une_equipe_externe_tiree_de_son_logo(
    admin: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(media, "UPLOADS_DIR", tmp_path)
    media.logo_color.cache_clear()
    Image.new("RGB", (40, 40), (20, 160, 60)).save(
        tmp_path / f"{LOGO}.webp", format="WEBP", lossless=True
    )
    admin.post("/api/admin/teams", json={"name": "Alpha", "color": "#8c1f28"})
    created = create(
        admin,
        ends_at=when(days=30),
        stages=[
            league(
                [
                    match(1, 1, "Alpha", "Vexalis", starts_at=when(days=1)),
                    match(1, 2, "Alpha", "Sans logo"),
                ]
            )
        ],
        # Alpha a un logo propre à l'événement : sa couleur reste celle de la page Équipes.
        participants=[
            {"name": "Vexalis", "logo_url": f"/media/{LOGO}.webp"},
            {"name": "Alpha", "logo_url": f"/media/{LOGO}.webp"},
        ],
    )
    teams = {t["name"]: t["color"] for t in detail(admin, created["slug"])["teams"]}
    assert teams == {"Alpha": "#8c1f28", "Vexalis": "#14a03c", "Sans logo": None}
    upcoming = admin.get("/api/events").json()["items"][0]["next_matches"][0]
    assert (upcoming["a_color"], upcoming["b_color"]) == ("#8c1f28", "#14a03c")
    media.logo_color.cache_clear()


def test_equipes_inscrites_sans_logo_conservees(admin: TestClient) -> None:
    created = create(admin, participants=[{"name": "Alpha"}, {"name": "Bravo", "logo_url": None}])
    view = admin.get(f"/api/admin/events/{created['id']}").json()
    assert [(p["name"], p["logo_url"]) for p in view["participants"]] == [
        ("Alpha", None),
        ("Bravo", None),
    ]


# --- Règlement en PDF -------------------------------------------------------------------------


def upload_pdf(admin: TestClient, content: bytes, name: str = "reglement.pdf") -> Any:
    return admin.post(
        "/api/admin/media/document", files={"file": (name, content, "application/pdf")}
    )


def test_reglement_pdf_importe_puis_servi(admin: TestClient) -> None:
    uploaded = upload_pdf(admin, b"%PDF-1.4 fake pdf body")
    assert uploaded.status_code == 201, uploaded.text
    url = uploaded.json()["url"]
    assert url.startswith("/media/") and url.endswith(".pdf")
    assert admin.get(url).content.startswith(b"%PDF-")

    created = create(admin, rules_file_url=url)
    assert detail(admin, created["slug"])["rules_file_url"] == url


def test_import_de_document_refuse_ce_qui_n_est_pas_un_pdf(admin: TestClient) -> None:
    assert upload_pdf(admin, b"MZ pas un pdf").status_code == 400  # signature absente
    assert upload_pdf(admin, b"%PDF-1.4", name="reglement.exe").status_code == 400
    too_big = b"%PDF-" + b"0" * (10 * 1024 * 1024)
    assert upload_pdf(admin, too_big).status_code == 413


def test_import_de_document_reserve_aux_gestionnaires_d_evenements(client: TestClient) -> None:
    assert upload_pdf(client, b"%PDF-1.4").status_code == 401


def test_adresse_de_reglement_pdf_invalide_refusee(admin: TestClient) -> None:
    for bad in (
        "https://exemple.fr/reglement.pdf",
        "/media/abc.pdf",
        "/media/" + "a" * 32 + ".png",
    ):
        refused = admin.post("/api/admin/events", json=payload(rules_file_url=bad))
        assert refused.status_code == 422, bad


# --- Mise en avant ----------------------------------------------------------------------------


def featured(admin: TestClient, **params: object) -> list[str]:
    items = admin.get("/api/events", params=params).json()["items"]
    return [e["title"] for e in items]


def test_evenement_mis_en_avant_passe_en_premier(admin: TestClient) -> None:
    create(admin, title="Premier", starts_at=when(days=-1), ends_at=when(days=9))
    create(admin, title="Vedette", starts_at=when(days=-2), ends_at=when(days=9), is_featured=True)
    create(admin, title="Bientôt", starts_at=when(days=2))
    create(admin, title="Vedette à venir", starts_at=when(days=20), is_featured=True)
    assert featured(admin, phase="ongoing") == ["Vedette", "Premier"]
    assert featured(admin, phase="upcoming") == ["Vedette à venir", "Bientôt"]


def test_mise_en_avant_cesse_a_la_fin_de_l_evenement(admin: TestClient) -> None:
    ended = create(
        admin, title="Fini", starts_at=when(days=-9), ends_at=when(days=-8), is_featured=True
    )
    live = create(
        admin, title="En cours", ends_at=when(days=3), starts_at=when(days=-1), is_featured=True
    )
    cancelled = create(
        admin,
        title="Annulé",
        ends_at=when(days=3),
        starts_at=when(days=-1),
        is_featured=True,
        is_cancelled=True,
    )
    flags = {e["title"]: e["is_featured"] for e in admin.get("/api/events").json()["items"]}
    assert flags == {"Fini": False, "En cours": True, "Annulé": False}
    # La saisie de l'administration voit l'état effectif : enregistrer la fiche retire la coche.
    assert admin.get(f"/api/admin/events/{ended['id']}").json()["is_featured"] is False
    assert admin.get(f"/api/admin/events/{live['id']}").json()["is_featured"] is True
    assert cancelled["is_featured"] is False


# --- Points au classement ---------------------------------------------------------------------


def played(rnd: int, a: str, b: str, a_score: int, b_score: int) -> dict[str, Any]:
    return match(rnd, 1, a, b, a_score=a_score, b_score=b_score)


def standing_rows(client: TestClient, slug: str) -> list[tuple[str, int, int]]:
    [table] = detail(client, slug)["stages"][0]["standings"]
    return [(r["name"], r["wins"], r["points"]) for r in table["rows"]]


def test_points_par_defaut_puis_ajustes_et_conserves(admin: TestClient) -> None:
    stage = league(
        [
            played(1, "Alpha", "Bravo", 2, 0),
            played(2, "Alpha", "Charlie", 2, 1),
            played(3, "Bravo", "Charlie", 2, 1),
        ]
    )
    created = create(admin, stages=[stage])
    assert standing_rows(admin, created["slug"]) == [
        ("Alpha", 2, 2),
        ("Bravo", 1, 1),
        ("Charlie", 0, 0),
    ]

    stage["manual_points"] = [
        {"group_name": "A", "name": "Alpha", "points": 3},
        {"group_name": "A", "name": "bravo", "points": 5},
    ]
    assert (
        admin.put(f"/api/admin/events/{created['id']}", json=payload(stages=[stage])).status_code
        == 200
    )
    # Les points ajustés remplacent ceux des victoires et font passer Bravo devant.
    assert standing_rows(admin, created["slug"]) == [
        ("Bravo", 1, 5),
        ("Alpha", 2, 3),
        ("Charlie", 0, 0),
    ]
    view = admin.get(f"/api/admin/events/{created['id']}").json()
    assert {(p["name"], p["points"]) for p in view["stages"][0]["manual_points"]} == {
        ("Alpha", 3),
        ("bravo", 5),
    }

    # Retirer l'ajustement rend les points calculés.
    stage["manual_points"] = []
    admin.put(f"/api/admin/events/{created['id']}", json=payload(stages=[stage]))
    assert standing_rows(admin, created["slug"])[0] == ("Alpha", 2, 2)


def test_points_s_appliquent_aussi_a_un_classement_saisi_a_la_main(admin: TestClient) -> None:
    stage = {
        "name": "Championnat",
        "format": "league",
        "matches": [],
        "manual_standings": [
            {
                "group_name": "A",
                "rows": [
                    {"name": "Alpha", "wins": 3, "losses": 0},
                    {"name": "Bravo", "wins": 2, "losses": 1},
                ],
            }
        ],
        "manual_points": [{"group_name": "A", "name": "Bravo", "points": 7}],
    }
    created = create(admin, stages=[stage])
    # L'ordre saisi est conservé ; les points sont ceux des victoires, sauf ajustement.
    assert standing_rows(admin, created["slug"]) == [("Alpha", 3, 3), ("Bravo", 2, 7)]


def test_points_ajustes_invalides_refuses(admin: TestClient) -> None:
    stage = league([played(1, "Alpha", "Bravo", 2, 0)])

    def status(points: list[dict[str, Any]], **stage_extra: Any) -> int:
        body = payload(stages=[{**stage, **stage_extra, "manual_points": points}])
        return admin.post("/api/admin/events", json=body).status_code

    row = {"group_name": "A", "name": "Alpha", "points": 3}
    assert status([row, {**row, "name": "ALPHA"}]) == 422  # deux fois la même équipe
    assert status([{**row, "points": 100000}]) == 422
    assert status([{**row, "name": " "}]) == 422
    elimination = {
        "name": "Playoffs",
        "format": "single_elimination",
        "matches": [],
        "manual_points": [row],
    }
    assert admin.post("/api/admin/events", json=payload(stages=[elimination])).status_code == 422


def test_format_libre_alimente_le_classement_du_championnat(admin: TestClient) -> None:
    aller = league(
        [
            match(1, 1, "Alpha", "Bravo", a_score=1, b_score=0),
            match(1, 2, "Charlie", "Delta", a_score=1, b_score=0),
        ]
    )
    retour = {
        "name": "Phase retour",
        "format": "free",
        "counts_toward": 0,
        "matches": [
            # Semaine 1 : le dernier bat le premier, la victoire vaut 3 points.
            match(
                1, 1, "Delta", "Alpha", a_score=1, b_score=0, win_points=3, starts_at=when(days=1)
            ),
            # Semaine 2 : pas encore joué.
            match(2, 1, "Bravo", "Charlie", starts_at=when(days=8)),
        ],
    }
    created = create(admin, stages=[aller, retour], ends_at=when(days=30))
    assert created["stages"][1]["counts_toward"] == 0
    assert created["stages"][1]["matches"][0]["win_points"] == 3

    event = detail(admin, created["slug"])
    [table] = event["stages"][0]["standings"]
    rows = {row["name"]: (row["wins"], row["losses"], row["points"]) for row in table["rows"]}
    assert rows == {
        "Delta": (1, 1, 3),
        "Alpha": (1, 1, 1),
        "Charlie": (1, 0, 1),
        "Bravo": (0, 1, 0),
    }
    assert table["rows"][0]["name"] == "Delta"
    # La phase retour affiche le même classement (celui du championnat).
    assert event["stages"][1]["standings"] == event["stages"][0]["standings"]

    # Les prochains matchs du bandeau reprennent les matchs datés du format libre (pas encore joués).
    listed = admin.get("/api/events", params={"phase": "ongoing"}).json()["items"]
    [summary] = [item for item in listed if item["slug"] == created["slug"]]
    assert [(m["a_name"], m["b_name"]) for m in summary["next_matches"]] == [("Bravo", "Charlie")]


def test_format_libre_seul_a_son_propre_classement(admin: TestClient) -> None:
    libre = {
        "name": "Tournoi",
        "format": "free",
        "matches": [match(1, 1, "Alpha", "Bravo", a_score=0, b_score=1, win_points=2)],
    }
    event = detail(admin, create(admin, stages=[libre])["slug"])
    [table] = event["stages"][0]["standings"]
    assert [(row["name"], row["points"]) for row in table["rows"]] == [("Bravo", 2), ("Alpha", 0)]
