"""Plan du site (`/sitemap.xml`) : pages publiques seulement, XML valide."""

from datetime import UTC, datetime, timedelta
from typing import Any
from xml.etree import ElementTree

import pytest
from fastapi.testclient import TestClient

from app.services import sitemap

from .conftest import ADMIN_ID, requires_postgres, sign_in

NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}


class FakeConn:
    """Rejoue, dans l'ordre des requêtes de `build_sitemap` : équipes, événements, actualités, coachs."""

    def __init__(self, *results: list[dict[str, Any]]) -> None:
        self._results = list(results)

    def execute(self, *_: object) -> "FakeConn":
        self._current = self._results.pop(0)
        return self

    def fetchall(self) -> list[dict[str, Any]]:
        return self._current


def locs(xml: str) -> list[str]:
    root = ElementTree.fromstring(xml)
    return [e.text or "" for e in root.findall("s:url/s:loc", NS)]


def test_pages_statiques_et_fiches() -> None:
    conn = FakeConn(
        [{"slug": "alpha"}],
        [{"slug": "cercle-open", "updated_at": datetime(2026, 10, 1, 12, tzinfo=UTC)}],
        [{"slug": "saison-1", "updated_at": datetime(2026, 9, 20, 8, tzinfo=UTC)}],
        [{"slug": "kairo", "updated_at": datetime(2026, 11, 2, 9, tzinfo=UTC)}],
    )
    xml = sitemap.build_sitemap(conn, "https://exemple.fr")  # type: ignore[arg-type]
    found = locs(xml)
    assert found[0] == "https://exemple.fr/"
    for path in ("/actualites", "/events", "/equipes", "/classement", "/recrutement"):
        assert f"https://exemple.fr{path}" in found
    assert "https://exemple.fr/equipes/alpha" in found
    assert "https://exemple.fr/events/cercle-open" in found
    assert "https://exemple.fr/actualites/saison-1" in found
    assert "https://exemple.fr/coaching" in found
    assert "https://exemple.fr/coaching/kairo" in found
    assert "<lastmod>2026-10-01</lastmod>" in xml
    # Rien de privé.
    assert not any(part in xml for part in ("/admin", "/compte", "/connexion"))


def test_caracteres_speciaux_echappes() -> None:
    conn = FakeConn([{"slug": "a&b"}], [], [], [])
    assert "https://exemple.fr/equipes/a&amp;b" in sitemap.build_sitemap(conn, "https://exemple.fr")  # type: ignore[arg-type]


@requires_postgres
def test_endpoint_exclut_brouillons_et_masques(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    soon = (datetime.now(UTC) + timedelta(days=3)).isoformat()
    for title, published in (("Publié", True), ("Brouillon", False)):
        response = client.post(
            "/api/admin/events", json={"title": title, "starts_at": soon, "is_published": published}
        )
        assert response.status_code == 201, response.text
    visible = client.post("/api/admin/teams", json={"name": "Alpha", "is_visible": True})
    hidden = client.post("/api/admin/teams", json={"name": "Secrete", "is_visible": False})
    assert visible.status_code == 201 and hidden.status_code == 201

    response = client.get("/sitemap.xml", headers={"host": "www.exemple.fr"})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/xml")
    found = locs(response.text)
    assert "https://www.exemple.fr/events/publie" in found
    assert "https://www.exemple.fr/equipes/alpha" in found
    assert not any("brouillon" in url or "secrete" in url for url in found)
