"""
Événements (PostgreSQL requis, cf. TEST_DATABASE_URL) : lecture publique (statut déduit des
dates, brouillons, ordre, filtres), page de détail avec bracket / résultats / visuels, gestion
réservée aux administrateurs.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres

NOW = datetime.now(UTC)


def when(**delta: float) -> str:
    return (NOW + timedelta(**delta)).isoformat()


def payload(**overrides: object) -> dict[str, object]:
    return {"title": "Cercle Open", "starts_at": when(days=3), "is_published": True, **overrides}


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def create(admin: TestClient, **overrides: object) -> dict[str, Any]:
    response = admin.post("/api/admin/events", json=payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def titles(client: TestClient, **params: object) -> list[str]:
    response = client.get("/api/events", params=params)
    assert response.status_code == 200, response.text
    return [e["title"] for e in response.json()["items"]]


def test_liste_publique_vide_sans_compte(client: TestClient) -> None:
    assert client.get("/api/events").json() == {"items": [], "total": 0}


def test_statut_deduit_des_dates(admin: TestClient) -> None:
    create(admin, title="Futur", starts_at=when(days=2))
    create(admin, title="Long", starts_at=when(days=-1), ends_at=when(days=1))
    create(admin, title="Fini", starts_at=when(days=-5), ends_at=when(days=-4))
    # Sans heure de fin : en cours pendant la durée par défaut (3 h), puis terminé.
    create(admin, title="Récent", starts_at=when(hours=-1))
    create(admin, title="Ancien", starts_at=when(hours=-4))
    phases = {e["title"]: e["phase"] for e in admin.get("/api/events").json()["items"]}
    assert phases == {
        "Futur": "upcoming",
        "Long": "ongoing",
        "Fini": "past",
        "Récent": "ongoing",
        "Ancien": "past",
    }


def test_tri_a_venir_croissant_termines_decroissant(admin: TestClient) -> None:
    for title, days in (("Dans 9 jours", 9), ("Dans 2 jours", 2), ("Dans 5 jours", 5)):
        create(admin, title=title, starts_at=when(days=days))
    for title, days in (("Il y a 9 jours", -9), ("Il y a 2 jours", -2), ("Il y a 5 jours", -5)):
        create(admin, title=title, starts_at=when(days=days), ends_at=when(days=days, hours=2))
    assert titles(admin, phase="upcoming") == ["Dans 2 jours", "Dans 5 jours", "Dans 9 jours"]
    assert titles(admin, phase="past") == ["Il y a 2 jours", "Il y a 5 jours", "Il y a 9 jours"]
    page = admin.get("/api/events", params={"phase": "past", "limit": 2, "offset": 2}).json()
    assert page["total"] == 3 and [e["title"] for e in page["items"]] == ["Il y a 9 jours"]


def test_brouillon_et_publication_programmee_absents_du_public(admin: TestClient) -> None:
    create(admin, title="Publié")
    draft = create(admin, title="Brouillon", is_published=False)
    assert titles(admin) == ["Publié"]
    assert admin.get(f"/api/events/{draft['slug']}").status_code == 404
    assert {e["title"] for e in admin.get("/api/admin/events").json()} == {"Publié", "Brouillon"}
    assert admin.get(f"/api/admin/events/{draft['id']}").status_code == 200


def test_republier_garde_la_date_de_premiere_publication(admin: TestClient) -> None:
    created = create(admin)
    first = created["published_at"]
    admin.put(f"/api/admin/events/{created['id']}", json=payload(is_published=False))
    again = admin.put(f"/api/admin/events/{created['id']}", json=payload())
    assert again.json()["published_at"] is not None
    assert created["published_at"] == first


def test_evenement_annule_filtrable(admin: TestClient) -> None:
    create(admin, title="Maintenu")
    create(admin, title="Annulé", starts_at=when(days=1), is_cancelled=True)
    assert titles(admin, phase="upcoming") == ["Annulé", "Maintenu"]
    assert titles(admin, phase="upcoming", include_cancelled="false") == ["Maintenu"]


def test_filtre_par_type(admin: TestClient) -> None:
    create(admin, title="Tournoi")
    create(admin, title="Concours", type="contest")
    assert titles(admin, type="contest") == ["Concours"]


def test_resume_indique_bracket_et_resultats_disponibles(admin: TestClient) -> None:
    create(admin, title="Vide")
    create(
        admin,
        title="Bracket",
        stages=[
            {
                "name": "Playoffs",
                "format": "single_elimination",
                "matches": [{"round_no": 1, "match_no": 1, "a_name": "A", "b_name": "B"}],
            }
        ],
    )
    create(admin, title="Podium", results=[{"place": 1, "name": "A"}])
    create(admin, title="Visuel", images=[{"url": "https://cdn.example/r.png"}])
    flags = {
        e["title"]: (e["has_bracket"], e["has_results"])
        for e in admin.get("/api/events").json()["items"]
    }
    assert flags == {
        "Vide": (False, False),
        "Bracket": (True, False),
        "Podium": (False, True),
        "Visuel": (False, True),
    }


def test_page_de_detail_complete(admin: TestClient) -> None:
    generated = admin.post(
        "/api/admin/events/bracket",
        json={"format": "single_elimination", "participants": ["A", "B", "C", "D"]},
    ).json()
    generated[0]["a_score"], generated[0]["b_score"] = 2, 0  # A bat D
    poules = admin.post(
        "/api/admin/events/bracket",
        json={"format": "round_robin", "participants": ["X", "Y", "Z"]},
    ).json()
    poules[0]["a_score"], poules[0]["b_score"] = 1, 0
    created = create(
        admin,
        title="Grand Tournoi",
        title_en="Big Tournament",
        summary="Résumé",
        body="Règlement **complet**",
        game="League of Legends",
        location="En ligne",
        prize="100 €",
        registration_status="open",
        registration_url="https://discord.gg/x",
        stream_url="https://twitch.tv/lecercle",
        bracket_url="https://www.hexcore.gg/x",
        stages=[
            {"name": "Poules", "format": "round_robin", "matches": poules},
            {
                "name": "Playoffs",
                "name_en": "Playoffs",
                "format": "single_elimination",
                "matches": generated,
            },
        ],
        results=[{"place": 2, "name": "B"}, {"place": 1, "name": "A", "detail": "300 points"}],
        images=[
            {"url": "https://cdn.example/1.png", "caption": "Podium"},
            {"url": "https://cdn.example/2.png"},
        ],
        slug="grand-tournoi",
    )
    assert created["slug"] == "grand-tournoi"

    detail = admin.get("/api/events/grand-tournoi").json()
    assert (detail["title_en"], detail["prize"], detail["registration_status"]) == (
        "Big Tournament",
        "100 €",
        "open",
    )
    assert detail["stream_url"] == "https://twitch.tv/lecercle"
    # Podium trié par place, visuels dans l'ordre saisi.
    assert [(r["place"], r["name"]) for r in detail["results"]] == [(1, "A"), (2, "B")]
    assert [i["url"][-5:] for i in detail["images"]] == ["1.png", "2.png"]
    # Phases dans l'ordre saisi ; classement des poules calculé côté serveur.
    poules_stage, playoffs = detail["stages"]
    assert poules_stage["format"] == "round_robin"
    [table] = poules_stage["standings"]
    assert table["group_name"] == "A" and table["rows"][0]["points"] == 3
    # Le vainqueur du premier match a avancé en finale à l'enregistrement.
    final = next(m for m in playoffs["matches"] if m["round_no"] == 2)
    assert final["a_name"] == "A" and final["b_name"] is None
    assert playoffs["standings"] == []


def test_modification_remplace_le_contenu_et_recalcule_les_qualifies(admin: TestClient) -> None:
    matches = admin.post(
        "/api/admin/events/bracket",
        json={"format": "single_elimination", "participants": ["A", "B"]},
    ).json()
    created = create(
        admin,
        stages=[{"name": "Finale", "format": "single_elimination", "matches": matches}],
        results=[{"place": 1, "name": "A"}],
    )
    matches[0]["a_score"], matches[0]["b_score"] = 0, 3
    updated = admin.put(
        f"/api/admin/events/{created['id']}",
        json=payload(
            stages=[{"name": "Finale", "format": "single_elimination", "matches": matches}],
            results=[],
        ),
    ).json()
    assert updated["results"] == []
    assert updated["stages"][0]["matches"][0]["winner"] == "b"


def test_suppression_efface_tout_le_contenu(admin: TestClient, db_conn: psycopg.Connection) -> None:
    matches = admin.post(
        "/api/admin/events/bracket",
        json={"format": "single_elimination", "participants": ["A", "B"]},
    ).json()
    created = create(
        admin,
        stages=[{"name": "Finale", "format": "single_elimination", "matches": matches}],
        results=[{"place": 1, "name": "A"}],
        images=[{"url": "https://cdn.example/1.png"}],
    )
    assert admin.delete(f"/api/admin/events/{created['id']}").status_code == 204
    for table in ("events", "event_stages", "event_matches", "event_results", "event_images"):
        assert db_conn.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"] == 0
    assert admin.delete(f"/api/admin/events/{created['id']}").status_code == 404


def test_slug_genere_puis_suffixe_et_conflit_explicite(admin: TestClient) -> None:
    first = create(admin, title="Cercle Open")
    second = create(admin, title="Cercle Open")
    assert (first["slug"], second["slug"]) == ("cercle-open", "cercle-open-2")
    clash = admin.post("/api/admin/events", json=payload(slug="cercle-open"))
    assert clash.status_code == 409


def test_evenement_inconnu_donne_404(admin: TestClient) -> None:
    missing = str(uuid4())
    assert admin.get(f"/api/admin/events/{missing}").status_code == 404
    assert admin.put(f"/api/admin/events/{missing}", json=payload()).status_code == 404
    assert admin.get("/api/events/n-existe-pas").status_code == 404


def test_saisie_invalide_refusee(admin: TestClient) -> None:
    for bad in (
        payload(title=" "),
        payload(type="gala"),
        payload(starts_at="2026-10-03T19:00:00"),
        payload(ends_at=when(days=-30)),
        payload(bracket_url="javascript:alert(1)", registration_status="open"),
        payload(
            stages=[
                {"name": "P", "format": "round_robin", "matches": [{"round_no": 1, "match_no": 1}]}
            ]
        ),
    ):
        assert admin.post("/api/admin/events", json=bad).status_code == 422
    assert admin.get("/api/admin/events").json() == []


def test_generation_de_bracket_et_erreurs(admin: TestClient) -> None:
    ok = admin.post(
        "/api/admin/events/bracket",
        json={"format": "double_elimination", "participants": ["A", "B", "C", "D"]},
    )
    assert ok.status_code == 200 and len(ok.json()) == 6  # 3 winners + 2 losers + finale
    bad = admin.post(
        "/api/admin/events/bracket",
        json={"format": "double_elimination", "participants": ["A", "B", "C"]},
    )
    assert bad.status_code == 422 and "Double élimination" in bad.json()["detail"]


def test_gestion_reservee_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    routes = [
        ("get", "/api/admin/events"),
        ("post", "/api/admin/events"),
        ("post", "/api/admin/events/bracket"),
        ("post", "/api/admin/events/bracket/propagate"),
        ("get", f"/api/admin/events/{uuid4()}"),
        ("put", f"/api/admin/events/{uuid4()}"),
        ("delete", f"/api/admin/events/{uuid4()}"),
    ]

    def call(method: str, path: str) -> int:
        kwargs = {"json": payload()} if method in ("post", "put") else {}
        return client.request(method, path, **kwargs).status_code

    assert {call(method, path) for method, path in routes} == {401}
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert {call(method, path) for method, path in routes} == {403}


def test_resultats_avec_plages_de_places(admin: TestClient) -> None:
    created = create(
        admin,
        results=[
            {"place": 5, "place_to": 8, "name": "Mireva"},
            {"place": 1, "name": "Nova", "detail": "500 €"},
            {"place": 3, "place_to": 4, "name": "Solenne"},
            {"place": 5, "place_to": 8, "name": "Vexalis"},
        ],
    )
    detail = admin.get(f"/api/events/{created['slug']}").json()
    assert [(r["place"], r["place_to"], r["name"]) for r in detail["results"]] == [
        (1, None, "Nova"),
        (3, 4, "Solenne"),
        (5, 8, "Mireva"),
        (5, 8, "Vexalis"),
    ]
    refused = admin.post(
        "/api/admin/events", json=payload(results=[{"place": 5, "place_to": 3, "name": "X"}])
    )
    assert refused.status_code == 422


def test_recalcul_du_tableau_sans_enregistrer(admin: TestClient) -> None:
    matches = admin.post(
        "/api/admin/events/bracket",
        json={"format": "single_elimination", "participants": ["A", "B", "C", "D"]},
    ).json()
    matches[0]["a_score"], matches[0]["b_score"] = 3, 1  # A bat D
    matches[1]["a_score"], matches[1]["b_score"] = 0, 2  # C bat B
    result = admin.post(
        "/api/admin/events/bracket/propagate",
        json={"format": "single_elimination", "matches": matches},
    )
    assert result.status_code == 200, result.text
    final = next(m for m in result.json() if m["round_no"] == 2)
    assert (final["a_name"], final["b_name"]) == ("A", "C")
    assert admin.get("/api/admin/events").json() == []  # rien n'a été enregistré

    bad = admin.post(
        "/api/admin/events/bracket/propagate",
        json={"format": "round_robin", "matches": matches},
    )
    assert bad.status_code == 422
