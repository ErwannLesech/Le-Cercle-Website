"""
Formulaire de recrutement (PostgreSQL requis, cf. TEST_DATABASE_URL) : enregistrement,
refus des saisies invalides, piège à robots, plafonds anti-spam, purge RGPD.
Les notifications (Discord, email) sont testées à part, dans test_notifications.py.
"""

from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.api import applications as applications_api
from app.core.config import settings
from app.db.init_db import init_db
from app.db.session import get_conn
from app.main import app
from app.services import notifications

from .conftest import requires_postgres

pytestmark = requires_postgres

MOTIVATION = "Je joue support depuis trois saisons et je cherche une structure sérieuse."


@pytest.fixture
def notified(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """Remplace l'envoi réel : garde les candidatures dont l'équipe aurait été prévenue."""
    sent: list[dict[str, Any]] = []
    monkeypatch.setattr(notifications, "notify_new_application", sent.append)
    return sent


@pytest.fixture
def client(isolated_db_url: str, notified: list[dict[str, Any]]) -> Iterator[TestClient]:
    init_db(isolated_db_url)

    def override_get_conn() -> Iterator[psycopg.Connection]:
        with psycopg.connect(isolated_db_url, row_factory=dict_row) as conn:
            yield conn

    app.dependency_overrides[get_conn] = override_get_conn
    applications_api._per_ip.reset()
    applications_api._overall.reset()
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()
        applications_api._per_ip.reset()
        applications_api._overall.reset()


def payload(**overrides: object) -> dict[str, object]:
    return {
        "role_sought": "player",
        "handle": "Nova",
        "contact": "nova#0001",
        "motivation": MOTIVATION,
        "link": "https://www.op.gg/summoners/euw/Nova-EUW",
        "consent": True,
        **overrides,
    }


def stored(db_conn: psycopg.Connection) -> list[dict[str, Any]]:
    return db_conn.execute("SELECT * FROM applications ORDER BY created_at").fetchall()


def test_candidature_enregistree_puis_equipe_prevenue(
    client: TestClient, db_conn: psycopg.Connection, notified: list[dict[str, Any]]
) -> None:
    response = client.post("/api/applications", json=payload())
    assert response.status_code == 201
    assert response.json() == {"received": True}  # ni identifiant ni contenu renvoyés

    (row,) = stored(db_conn)
    assert (row["role_sought"], row["handle"], row["contact"]) == ("player", "Nova", "nova#0001")
    assert row["motivation"] == MOTIVATION and row["status"] == "new"
    assert row["link"] == "https://www.op.gg/summoners/euw/Nova-EUW"
    assert row["consent_at"] is not None
    retention = row["purge_after"] - row["created_at"]
    assert retention.days == settings.application_retention_days

    (application,) = notified
    assert application["id"] == row["id"] and application["role_sought"] == "player"


def test_aucun_compte_n_est_necessaire_et_le_lien_est_facultatif_pour_un_coach(
    client: TestClient, db_conn: psycopg.Connection
) -> None:
    response = client.post("/api/applications", json=payload(role_sought="coach", link=None))
    assert response.status_code == 201
    assert stored(db_conn)[0]["link"] is None


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"link": None}, "link"),  # joueur sans OP.GG
        ({"link": "javascript:alert(1)"}, "link"),
        ({"role_sought": "creator", "link": None}, "link"),
        ({"consent": False}, "consent"),
        ({"role_sought": "president"}, "role_sought"),
        ({"motivation": "court"}, "motivation"),
        ({"handle": ""}, "handle"),
        ({"contact": "x"}, "contact"),
    ],
)
def test_saisies_invalides_refusees_avec_le_champ_en_cause(
    client: TestClient,
    db_conn: psycopg.Connection,
    notified: list[dict[str, Any]],
    overrides: dict[str, object],
    field: str,
) -> None:
    response = client.post("/api/applications", json=payload(**overrides))
    assert response.status_code == 422
    assert field in [error["loc"][-1] for error in response.json()["detail"]]
    assert stored(db_conn) == [] and notified == []


def test_consentement_absent_du_corps_refuse(client: TestClient) -> None:
    body = payload()
    del body["consent"]
    assert client.post("/api/applications", json=body).status_code == 422


def test_piege_a_robots_repond_comme_un_succes_sans_rien_enregistrer(
    client: TestClient, db_conn: psycopg.Connection, notified: list[dict[str, Any]]
) -> None:
    response = client.post("/api/applications", json=payload(website="http://spam.example"))
    assert response.status_code == 201 and response.json() == {"received": True}
    assert stored(db_conn) == [] and notified == []


def test_plafond_par_adresse_ip(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    monkeypatch.setattr(settings, "application_max_per_ip_per_hour", 2)
    assert [client.post("/api/applications", json=payload()).status_code for _ in range(2)] == [
        201,
        201,
    ]
    blocked = client.post("/api/applications", json=payload())
    assert blocked.status_code == 429
    assert blocked.headers["Retry-After"] == "3600"
    assert len(stored(db_conn)) == 2


def test_plafond_global_par_heure(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    monkeypatch.setattr(settings, "application_max_per_hour", 1)
    assert client.post("/api/applications", json=payload()).status_code == 201
    assert client.post("/api/applications", json=payload()).status_code == 429
    assert len(stored(db_conn)) == 1


def test_une_ip_bloquee_n_epuise_pas_le_plafond_global(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "application_max_per_ip_per_hour", 1)
    monkeypatch.setattr(settings, "application_max_per_hour", 3)
    assert client.post("/api/applications", json=payload()).status_code == 201
    for _ in range(10):
        assert client.post("/api/applications", json=payload()).status_code == 429
    # Le plafond global n'a été consommé que par la candidature acceptée.
    assert applications_api._overall.allow("*", 2)


def test_les_candidatures_refusees_ne_comptent_pas_dans_les_plafonds(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "application_max_per_ip_per_hour", 1)
    # Le corps est validé avant le plafond : une erreur de saisie ne consomme rien.
    assert client.post("/api/applications", json=payload(consent=False)).status_code == 422
    assert client.post("/api/applications", json=payload()).status_code == 201


def test_purge_des_candidatures_echues_sauf_celles_acceptees(
    client: TestClient, db_conn: psycopg.Connection
) -> None:
    insert = """
        INSERT INTO applications (role_sought, handle, contact, motivation, status, purge_after)
        VALUES ('coach', %s, 'x@example.com', %s, %s, now() + %s::interval)
    """
    for handle, status, delay in (
        ("echue-refusee", "rejected", "-1 day"),
        ("echue-nouvelle", "new", "-1 day"),
        ("echue-acceptee", "accepted", "-1 day"),
        ("encore-valide", "new", "30 days"),
    ):
        db_conn.execute(insert, (handle, MOTIVATION, status, delay))

    assert client.post("/api/applications", json=payload(handle="Nouvelle")).status_code == 201
    assert sorted(row["handle"] for row in stored(db_conn)) == [
        "Nouvelle",
        "echue-acceptee",
        "encore-valide",
    ]
