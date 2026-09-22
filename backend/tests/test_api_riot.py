"""
Classement SoloQ par l'API (PostgreSQL requis, cf. TEST_DATABASE_URL) : lecture
publique, bouton « Actualiser », gestion des comptes en administration.

Riot est simulé et la file d'attente est remplacée par un double : on vérifie
ici qu'une demande est bien DÉPOSÉE, pas ce qu'elle fait ensuite
(cf. test_riot_refresh.py et test_riot_queue.py).
"""

from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import riot_api, riot_queue, riot_refresh

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


@pytest.fixture(autouse=True)
def riot_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "RGAPI-test")
    monkeypatch.setattr(settings, "riot_platform", "euw1")


@pytest.fixture(autouse=True)
def submitted(monkeypatch: pytest.MonkeyPatch) -> list[riot_queue.Job]:
    """File simulée : aucune demande n'est exécutée, aucun thread n'est lancé."""
    jobs: list[riot_queue.Job] = []

    def fake_submit(
        scope: str,
        *,
        account_ids: list[UUID] | None = None,
        force: bool = False,
        label: str = "",
    ) -> riot_queue.Job:
        riot_refresh.scope_of(scope)  # comme la vraie file : périmètre inconnu = KeyError
        job = riot_queue.Job("test1234", scope, account_ids, force, label)
        jobs.append(job)
        return job

    monkeypatch.setattr(riot_queue, "submit", fake_submit)
    return jobs


@pytest.fixture(autouse=True)
def riot_account_found(monkeypatch: pytest.MonkeyPatch) -> None:
    def find_account(game_name: str, tag_line: str, **_: Any) -> dict[str, Any]:
        return {"puuid": f"puuid-{game_name.lower()}", "gameName": game_name, "tagLine": tag_line}

    monkeypatch.setattr(riot_api, "find_account", find_account)


def add_account(admin: TestClient, riot_id: str = "R-One#EUW", **overrides: Any) -> dict[str, Any]:
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": riot_id, **overrides})
    assert response.status_code == 201, response.text
    return response.json()


def set_rank(conn: psycopg.Connection, account_id: str, tier: str, division: str, lp: int) -> None:
    conn.execute(
        "UPDATE riot_accounts SET tier = %s, division = %s, league_points = %s WHERE id = %s",
        (tier, division, lp, account_id),
    )


# --- Lecture publique -------------------------------------------------------


def test_classement_vide(client: TestClient) -> None:
    response = client.get("/api/ladder")
    assert response.status_code == 200 and response.json() == []


def test_classement_trie_par_rang(
    admin: TestClient, db_conn: psycopg.Connection
) -> None:
    gold = add_account(admin, "Gold#EUW")
    diamond = add_account(admin, "Diams#EUW")
    challenger = add_account(admin, "Chall#EUW")
    unranked = add_account(admin, "Nouveau#EUW")
    set_rank(db_conn, gold["id"], "GOLD", "I", 80)
    set_rank(db_conn, diamond["id"], "DIAMOND", "IV", 12)
    set_rank(db_conn, challenger["id"], "CHALLENGER", None, 900)

    ladder = admin.get("/api/ladder").json()

    assert [entry["riot_id"] for entry in ladder] == [
        "Chall#EUW",
        "Diams#EUW",
        "Gold#EUW",
        "Nouveau#EUW",
    ]
    assert ladder[-1]["id"] == unranked["id"]


def test_meme_palier_departage_aux_lp(admin: TestClient, db_conn: psycopg.Connection) -> None:
    petit = add_account(admin, "Petit#EUW")
    grand = add_account(admin, "Grand#EUW")
    set_rank(db_conn, petit["id"], "EMERALD", "II", 10)
    set_rank(db_conn, grand["id"], "EMERALD", "II", 90)
    assert [e["riot_id"] for e in admin.get("/api/ladder").json()] == ["Grand#EUW", "Petit#EUW"]


def test_division_prime_sur_les_lp(admin: TestClient, db_conn: psycopg.Connection) -> None:
    """EMERALD I à 10 LP passe devant EMERALD IV à 99 LP."""
    haut = add_account(admin, "Haut#EUW")
    bas = add_account(admin, "Bas#EUW")
    set_rank(db_conn, haut["id"], "EMERALD", "I", 10)
    set_rank(db_conn, bas["id"], "EMERALD", "IV", 99)
    assert [e["riot_id"] for e in admin.get("/api/ladder").json()] == ["Haut#EUW", "Bas#EUW"]


def test_compte_masque_absent_du_classement(admin: TestClient) -> None:
    visible = add_account(admin, "Visible#EUW")
    hidden = add_account(admin, "Cache#EUW", is_visible=False)

    ladder = admin.get("/api/ladder").json()
    assert [entry["id"] for entry in ladder] == [visible["id"]]
    assert admin.get(f"/api/ladder/{hidden['id']}").status_code == 404
    # L'administration, elle, le voit toujours.
    assert len(admin.get("/api/admin/riot/accounts").json()) == 2


def test_fiche_d_un_compte(admin: TestClient) -> None:
    account = add_account(admin, "R-One#EUW")
    detail = admin.get(f"/api/ladder/{account['id']}").json()
    assert detail["riot_id"] == "R-One#EUW"
    assert detail["ranks"] == [] and detail["matches"] == []


def test_compte_inconnu(client: TestClient) -> None:
    assert client.get(f"/api/ladder/{uuid4()}").status_code == 404


# --- Bouton « Actualiser » --------------------------------------------------


def test_le_bouton_depose_une_demande(
    admin: TestClient, submitted: list[riot_queue.Job]
) -> None:
    account = add_account(admin)
    submitted.clear()  # l'ajout du compte en a déjà déposé une

    response = admin.post(f"/api/ladder/{account['id']}/refresh")

    assert response.status_code == 202
    assert response.json()["state"] == "queued"
    assert len(submitted) == 1
    job = submitted[0]
    assert job.account_ids == [UUID(account["id"])]
    # Le bouton ne force jamais : le délai minimum entre deux rafraîchissements s'applique.
    assert job.force is False and job.label == "bouton du site"


def test_le_bouton_est_plafonne_par_adresse_ip(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "riot_refresh_max_per_ip_per_hour", 2)
    from app.api import riot as riot_api_routes

    riot_api_routes._per_ip.reset()
    account = add_account(admin)

    codes = [admin.post(f"/api/ladder/{account['id']}/refresh").status_code for _ in range(3)]
    assert codes == [202, 202, 429]


def test_le_bouton_refuse_un_compte_inconnu(client: TestClient) -> None:
    assert client.post(f"/api/ladder/{uuid4()}/refresh").status_code == 404


def test_sans_cle_riot_le_bouton_repond_service_indisponible(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    account = add_account(admin)
    monkeypatch.setattr(settings, "riot_api_key", "")
    assert admin.post(f"/api/ladder/{account['id']}/refresh").status_code == 503


def test_etat_de_la_file_est_public(client: TestClient) -> None:
    status = client.get("/api/ladder/sync").json()
    assert set(status) >= {"configured", "queued", "running", "jobs", "rate_limiter"}


# --- Administration ---------------------------------------------------------


def test_ajout_d_un_compte_et_premiere_synchronisation(
    admin: TestClient, submitted: list[riot_queue.Job]
) -> None:
    account = add_account(admin, " R-One#euw ", display_name="R-One (main)")

    assert account["riot_id"] == "R-One#EUW"
    assert account["puuid"] == "puuid-r-one"
    assert account["display_name"] == "R-One (main)"
    assert account["tier"] == "UNRANKED" and account["refreshed_at"] is None
    # Un compte tout neuf n'a aucune donnée : on la demande tout de suite, sans délai.
    assert (submitted[-1].scope, submitted[-1].force) == ("full", True)


def test_riot_id_invalide_refuse_avant_tout_appel(admin: TestClient) -> None:
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": "sans-tag"})
    assert response.status_code == 422


def test_riot_id_inconnu_de_riot(admin: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    def absent(*_: Any, **__: Any) -> dict[str, Any]:
        raise riot_api.RiotNotFound("introuvable")

    monkeypatch.setattr(riot_api, "find_account", absent)
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": "Fantome#EUW"})
    assert response.status_code == 404 and "Fantome#EUW" in response.json()["detail"]


def test_cle_expiree_remontee_telle_quelle(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refused(*_: Any, **__: Any) -> dict[str, Any]:
        raise riot_api.RiotAuthError("Clé Riot refusée (HTTP 403) : clé expirée")

    monkeypatch.setattr(riot_api, "find_account", refused)
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": "R-One#EUW"})
    assert response.status_code == 502 and "expirée" in response.json()["detail"]


def test_compte_en_double_refuse(admin: TestClient) -> None:
    add_account(admin, "R-One#EUW")
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": "R-One#EUW"})
    assert response.status_code == 409


def test_sans_cle_riot_aucun_ajout_possible(
    admin: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "riot_api_key", "")
    response = admin.post("/api/admin/riot/accounts", json={"riot_id": "R-One#EUW"})
    assert response.status_code == 503


def test_un_seul_compte_principal_par_joueur(admin: TestClient) -> None:
    player = admin.post("/api/admin/players", json={"handle": "R-One"}).json()
    first = add_account(admin, "Main#EUW", player_id=player["id"], is_main=True)
    second = add_account(admin, "Smurf#EUW", player_id=player["id"])

    # Promouvoir le second compte démet le premier.
    promoted = admin.put(
        f"/api/admin/riot/accounts/{second['id']}",
        json={"player_id": player["id"], "is_main": True, "is_visible": True},
    )
    assert promoted.status_code == 200 and promoted.json()["is_main"] is True
    assert admin.get(f"/api/admin/riot/accounts/{first['id']}").json()["is_main"] is False
    # Et la fiche du joueur affiche le compte principal en premier.
    [player_out] = admin.get("/api/players").json()
    assert [account["riot_id"] for account in player_out["accounts"]] == ["Smurf#EUW", "Main#EUW"]


def test_suppression_d_un_compte(admin: TestClient) -> None:
    account = add_account(admin)
    assert admin.delete(f"/api/admin/riot/accounts/{account['id']}").status_code == 204
    assert admin.get("/api/ladder").json() == []
    assert admin.delete(f"/api/admin/riot/accounts/{account['id']}").status_code == 404


def test_synchronisation_demandee_depuis_l_administration(
    admin: TestClient, submitted: list[riot_queue.Job]
) -> None:
    response = admin.post("/api/admin/riot/sync", json={"scope": "ranks", "force": True})
    assert response.status_code == 202
    job = submitted[-1]
    assert (job.scope, job.account_ids, job.force) == ("ranks", None, True)


def test_perimetre_inconnu_refuse(admin: TestClient) -> None:
    response = admin.post("/api/admin/riot/sync", json={"scope": "inconnu"})
    assert response.status_code == 422
    assert "ladder" in response.json()["detail"]  # les périmètres valables sont listés


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", "/api/admin/riot/accounts"),
        ("post", "/api/admin/riot/sync"),
        ("get", "/api/admin/riot/status"),
    ],
)
def test_administration_reservee_aux_administrateurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, method: str, path: str
) -> None:
    def call() -> int:
        if method == "get":
            return client.get(path).status_code
        return client.post(path, json={}).status_code

    assert call() == 401
    sign_in(client, monkeypatch, MEMBER_ID, "Membre")
    assert call() == 403
