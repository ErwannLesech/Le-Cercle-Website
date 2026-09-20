"""
Partenaires (PostgreSQL requis, cf. TEST_DATABASE_URL) : lecture publique
(niveaux, ordre, masqués) et gestion réservée aux administrateurs.
"""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres


def payload(**overrides: object) -> dict[str, object]:
    return {"name": "Kairo", "url": "https://kairo.example", **overrides}


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


def create(admin: TestClient, **overrides: object) -> dict[str, object]:
    response = admin.post("/api/admin/partners", json=payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def test_liste_publique_vide_sans_compte(client: TestClient) -> None:
    response = client.get("/api/partners")
    assert response.status_code == 200 and response.json() == []


def test_creation_puis_lecture_publique(admin: TestClient) -> None:
    created = create(
        admin, description="Périphériques.", category="Jeux", category_en="Gaming", since_year=2025
    )
    assert created["tier"] == "supporter" and created["is_visible"] is True

    [listed] = admin.get("/api/partners").json()
    assert listed["name"] == "Kairo" and listed["url"] == "https://kairo.example"
    assert (listed["category"], listed["category_en"], listed["since_year"]) == (
        "Jeux",
        "Gaming",
        2025,
    )
    # La vue publique n'expose rien de l'administration.
    assert "sort_order" not in listed and "is_visible" not in listed


def test_tri_par_niveau_puis_ordre_puis_nom(admin: TestClient) -> None:
    create(admin, name="Zed", tier="supporter")
    create(admin, name="Bravo", tier="official", sort_order=2)
    create(admin, name="Alpha", tier="official", sort_order=2)
    create(admin, name="Premier", tier="official", sort_order=1)
    create(admin, name="Titre", tier="title")
    names = [p["name"] for p in admin.get("/api/partners").json()]
    assert names == ["Titre", "Premier", "Alpha", "Bravo", "Zed"]


def test_partenaire_masque_absent_du_public_mais_visible_en_admin(admin: TestClient) -> None:
    create(admin, name="Visible")
    hidden = create(admin, name="Masqué", is_visible=False)
    assert [p["name"] for p in admin.get("/api/partners").json()] == ["Visible"]
    assert {p["name"] for p in admin.get("/api/admin/partners").json()} == {"Visible", "Masqué"}
    assert admin.get(f"/api/admin/partners/{hidden['id']}").status_code == 200


def test_modification(admin: TestClient) -> None:
    created = create(admin, tier="supporter")
    response = admin.put(
        f"/api/admin/partners/{created['id']}",
        json=payload(name="Kairo Pro", tier="title", description_en="Gear.", is_visible=False),
    )
    assert response.status_code == 200
    body = response.json()
    assert (body["name"], body["tier"], body["description_en"]) == ("Kairo Pro", "title", "Gear.")
    assert body["is_visible"] is False
    assert admin.get("/api/partners").json() == []


def test_suppression(admin: TestClient) -> None:
    created = create(admin)
    assert admin.delete(f"/api/admin/partners/{created['id']}").status_code == 204
    assert admin.get(f"/api/admin/partners/{created['id']}").status_code == 404
    assert admin.delete(f"/api/admin/partners/{created['id']}").status_code == 404


def test_partenaire_inconnu_donne_404(admin: TestClient) -> None:
    missing = str(uuid4())
    assert admin.get(f"/api/admin/partners/{missing}").status_code == 404
    assert admin.put(f"/api/admin/partners/{missing}", json=payload()).status_code == 404


def test_saisie_invalide_refusee(admin: TestClient) -> None:
    for bad in (
        payload(name=" "),
        payload(tier="gold"),
        payload(url="javascript:alert(1)"),
        payload(logo_url="data:image/svg+xml,<svg/>"),
    ):
        assert admin.post("/api/admin/partners", json=bad).status_code == 422
    assert admin.get("/api/admin/partners").json() == []


def test_gestion_reservee_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    routes = [
        ("get", "/api/admin/partners"),
        ("post", "/api/admin/partners"),
        ("get", f"/api/admin/partners/{uuid4()}"),
        ("put", f"/api/admin/partners/{uuid4()}"),
        ("delete", f"/api/admin/partners/{uuid4()}"),
    ]

    def call(method: str, path: str) -> int:
        kwargs = {"json": payload()} if method in ("post", "put") else {}
        return client.request(method, path, **kwargs).status_code

    assert {call(method, path) for method, path in routes} == {401}
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert {call(method, path) for method, path in routes} == {403}
