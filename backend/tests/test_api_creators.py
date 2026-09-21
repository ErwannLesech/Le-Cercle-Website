"""
Créateurs (PostgreSQL requis, cf. TEST_DATABASE_URL) : lecture publique (ordre, masqués,
badge « En direct »), gestion réservée aux administrateurs, doublons de chaîne Twitch.
Le suivi Twitch lui-même est dans test_twitch.py.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres


def payload(**overrides: object) -> dict[str, object]:
    return {"handle": "Mayu", "twitch_login": "mayu_lol", **overrides}


@pytest.fixture(autouse=True)
def twitch_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ces tests ne parlent jamais à Twitch, même si un .env réel le configure."""
    monkeypatch.setattr(settings, "twitch_eventsub_secret", "")


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def create(admin: TestClient, **overrides: object) -> dict[str, object]:
    response = admin.post("/api/admin/creators", json=payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def test_liste_publique_vide_sans_compte(client: TestClient) -> None:
    response = client.get("/api/creators")
    assert response.status_code == 200 and response.json() == []


def test_creation_puis_lecture_publique(admin: TestClient) -> None:
    created = create(
        admin,
        game="League of Legends",
        role="Streamer",
        role_en="Streamer EN",
        description="Ranked tous les soirs.",
        socials={"youtube": "https://youtube.com/@mayu", "tiktok": ""},
    )
    assert created["is_live"] is False and created["is_visible"] is True
    assert created["twitch_tracking"] is False  # Twitch non configuré dans les tests

    [listed] = admin.get("/api/creators").json()
    assert (listed["handle"], listed["twitch_login"]) == ("Mayu", "mayu_lol")
    assert (listed["game"], listed["role"], listed["role_en"]) == (
        "League of Legends",
        "Streamer",
        "Streamer EN",
    )
    assert listed["socials"] == {"youtube": "https://youtube.com/@mayu"}
    # La vue publique n'expose rien de l'administration ni du suivi Twitch.
    hidden = {"sort_order", "is_visible", "twitch_tracking", "twitch_user_id", "created_at"}
    assert hidden.isdisjoint(listed)


def test_tri_en_direct_puis_ordre_puis_pseudo(admin: TestClient) -> None:
    create(admin, handle="Zed", twitch_login="zed_tv")
    create(admin, handle="Bravo", twitch_login="bravo_tv", sort_order=2)
    create(admin, handle="Alpha", twitch_login="alpha_tv", sort_order=2)
    create(admin, handle="Premier", twitch_login="premier_tv", sort_order=1)
    live = create(admin, handle="Dernier", twitch_login="dernier_tv", sort_order=99)
    assert (
        admin.put(f"/api/admin/creators/{live['id']}/live", json={"is_live": True}).status_code
        == 200
    )

    # Le live passe devant malgré son ordre 99 ; Zed (ordre 0) précède les ordres 1 puis 2.
    names = [c["handle"] for c in admin.get("/api/creators").json()]
    assert names == ["Dernier", "Zed", "Premier", "Alpha", "Bravo"]


def test_createur_masque_absent_du_public_mais_visible_en_admin(admin: TestClient) -> None:
    create(admin, handle="Visible", twitch_login="visible_tv")
    hidden = create(admin, handle="Masqué", twitch_login="masque_tv", is_visible=False)
    assert [c["handle"] for c in admin.get("/api/creators").json()] == ["Visible"]
    assert {c["handle"] for c in admin.get("/api/admin/creators").json()} == {"Visible", "Masqué"}
    assert admin.get(f"/api/admin/creators/{hidden['id']}").status_code == 200


def test_modification(admin: TestClient) -> None:
    created = create(admin)
    response = admin.put(
        f"/api/admin/creators/{created['id']}",
        json=payload(handle="Mayu TV", description_en="Ranked.", is_visible=False),
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["handle"], body["description_en"], body["is_visible"]) == (
        "Mayu TV",
        "Ranked.",
        False,
    )
    assert admin.get("/api/creators").json() == []


def test_changer_de_chaine_efface_le_badge_en_direct(admin: TestClient) -> None:
    created = create(admin)
    admin.put(f"/api/admin/creators/{created['id']}/live", json={"is_live": True})
    same = admin.put(f"/api/admin/creators/{created['id']}", json=payload(handle="Mayu 2"))
    assert same.json()["is_live"] is True  # même chaîne : le badge reste
    other = admin.put(f"/api/admin/creators/{created['id']}", json=payload(twitch_login="autre_tv"))
    assert (other.json()["twitch_login"], other.json()["is_live"]) == ("autre_tv", False)


def test_bascule_manuelle_du_badge(admin: TestClient) -> None:
    created = create(admin)
    on = admin.put(f"/api/admin/creators/{created['id']}/live", json={"is_live": True})
    assert on.status_code == 200 and on.json()["is_live"] is True
    assert admin.get("/api/creators").json()[0]["is_live"] is True
    off = admin.put(f"/api/admin/creators/{created['id']}/live", json={"is_live": False})
    assert off.json()["is_live"] is False


def test_meme_chaine_twitch_refusee_a_la_creation_et_a_la_modification(admin: TestClient) -> None:
    create(admin)
    duplicate = admin.post("/api/admin/creators", json=payload(handle="Autre"))
    assert duplicate.status_code == 409
    other = create(admin, handle="Noxen", twitch_login="noxen_tv")
    clash = admin.put(f"/api/admin/creators/{other['id']}", json=payload(handle="Noxen"))
    assert clash.status_code == 409
    assert len(admin.get("/api/admin/creators").json()) == 2


def test_suppression(admin: TestClient) -> None:
    created = create(admin)
    assert admin.delete(f"/api/admin/creators/{created['id']}").status_code == 204
    assert admin.get(f"/api/admin/creators/{created['id']}").status_code == 404
    assert admin.delete(f"/api/admin/creators/{created['id']}").status_code == 404


def test_createur_inconnu_donne_404(admin: TestClient) -> None:
    missing = str(uuid4())
    assert admin.get(f"/api/admin/creators/{missing}").status_code == 404
    assert admin.put(f"/api/admin/creators/{missing}", json=payload()).status_code == 404
    live = admin.put(f"/api/admin/creators/{missing}/live", json={"is_live": True})
    assert live.status_code == 404


def test_saisie_invalide_refusee(admin: TestClient) -> None:
    for bad in (
        payload(handle=" "),
        payload(twitch_login="pas valide"),
        payload(socials={"x": "javascript:alert(1)"}),
        payload(socials={"myspace": "https://a.b"}),
        payload(avatar_url="data:image/svg+xml,<svg/>"),
    ):
        assert admin.post("/api/admin/creators", json=bad).status_code == 422
    assert admin.get("/api/admin/creators").json() == []


def test_relance_du_suivi_refusee_quand_twitch_nest_pas_configure(admin: TestClient) -> None:
    created = create(admin)
    response = admin.post(f"/api/admin/creators/{created['id']}/twitch-sync")
    assert response.status_code == 503


def test_gestion_reservee_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    routes = [
        ("get", "/api/admin/creators"),
        ("post", "/api/admin/creators"),
        ("get", f"/api/admin/creators/{uuid4()}"),
        ("put", f"/api/admin/creators/{uuid4()}"),
        ("delete", f"/api/admin/creators/{uuid4()}"),
        ("put", f"/api/admin/creators/{uuid4()}/live"),
        ("post", f"/api/admin/creators/{uuid4()}/twitch-sync"),
    ]

    def call(method: str, path: str) -> int:
        kwargs = {"json": payload()} if method in ("post", "put") else {}
        return client.request(method, path, **kwargs).status_code

    assert {call(method, path) for method, path in routes} == {401}
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert {call(method, path) for method, path in routes} == {403}
