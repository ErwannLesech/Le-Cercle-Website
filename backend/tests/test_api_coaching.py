"""
Coaching (PostgreSQL requis, cf. TEST_DATABASE_URL) : profil et validation d'un coach, créneaux,
réservation (concurrence, séries, mineurs), commission copiée sur chaque séance, tâche de fond.
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.services import coaching, coaching_bookings
from app.services import coaching_notifications as notifications

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres

COACH_ID = MEMBER_ID
STUDENT_ID = "333333333333333333"
OTHER_STUDENT_ID = "444444444444444444"
ADULT = "1990-05-01"


@pytest.fixture(autouse=True)
def coaching_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "coaching_enabled", True)


@pytest.fixture
def guardian_mails(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """Remplace l'e-mail au représentant légal : on y lit le jeton, rien ne part."""
    sent: list[dict[str, Any]] = []

    def fake(to: str, guardian_name: str, student_name: str, token: str, sessions: Any) -> bool:
        sent.append({"to": to, "token": token, "sessions": list(sessions)})
        return True

    monkeypatch.setattr(notifications, "send_guardian_request", fake)
    return sent


@pytest.fixture
def login(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Callable[[str, str], None]:
    def sign(discord_id: str, name: str) -> None:
        sign_in(client, monkeypatch, discord_id, name)

    return sign


def staff_setup(client: TestClient, login: Callable[[str, str], None], **offer: object) -> dict:
    """Admin crée le coach, le coach remplit son profil, soumet, l'admin l'active."""
    login(COACH_ID, "Coach")
    login(ADMIN_ID, "Aton")
    created = client.post(
        "/api/admin/coaching/coaches", json={"discord_id": COACH_ID, "display_name": "Coach Mayu"}
    )
    assert created.status_code == 201, created.text
    coach = created.json()
    login(COACH_ID, "Coach")
    profile = client.put(
        "/api/coaching/coach/profile",
        json={
            "display_name": "Coach Mayu",
            "headline": "Macro et vision",
            "bio": "Ancien joueur, je travaille la macro.",
            "roles": ["jungle", "mid"],
            "languages": ["fr", "en"],
            "siret": "123 456 789 00012",
            "references": [{"kind": "achievement", "title": "Top 4 LFL2", "year": 2025}],
        },
    )
    assert profile.status_code == 200, profile.text
    offer_body = {"title": "Revue de VOD", "duration_minutes": 60, **offer}
    assert client.post("/api/coaching/coach/offers", json=offer_body).status_code == 201
    rules = [{"weekday": day, "start_time": "08:00:00", "end_time": "22:00:00"} for day in range(7)]
    assert client.put("/api/coaching/coach/availability/rules", json=rules).status_code == 200
    submitted = client.post("/api/coaching/coach/submit")
    assert submitted.status_code == 200, submitted.text
    login(ADMIN_ID, "Aton")
    activated = client.put(f"/api/admin/coaching/coaches/{coach['id']}", json={"status": "active"})
    assert activated.status_code == 200, activated.text
    return activated.json()


def first_slot(
    client: TestClient, slug: str = "coach-mayu", offer_index: int = 0
) -> tuple[str, str]:
    profile = client.get(f"/api/coaching/coaches/{slug}").json()
    offer_id = profile["offers"][offer_index]["id"]
    slots = client.get(f"/api/coaching/coaches/{slug}/slots", params={"offer_id": offer_id}).json()
    assert slots["starts"], "le coach devrait avoir des créneaux dans les 14 prochains jours"
    return offer_id, slots["starts"][0]


def book(client: TestClient, offer_id: str, start: str, **extra: object):
    return client.post(
        "/api/coaching/coaches/coach-mayu/bookings",
        json={"offer_id": offer_id, "starts_at": start, "accept_rules": True, **extra},
    )


# --- Module fermé, droits ------------------------------------------------------------


def test_module_ferme_tant_que_le_drapeau_est_faux(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "coaching_enabled", False)
    assert client.get("/api/coaching/coaches").status_code == 404
    assert client.get("/api/admin/coaching/settings").status_code == 404


def test_administration_reservee_aux_droits_coaching(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    assert client.get("/api/admin/coaching/settings").status_code == 401
    login(STUDENT_ID, "Élève")
    assert client.get("/api/admin/coaching/settings").status_code == 403


# --- Profil et validation ------------------------------------------------------------


def test_un_coach_non_valide_n_est_pas_public(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    login(COACH_ID, "Coach")
    login(ADMIN_ID, "Aton")
    client.post(
        "/api/admin/coaching/coaches", json={"discord_id": COACH_ID, "display_name": "Coach Mayu"}
    )
    assert client.get("/api/coaching/coaches").json() == []
    assert client.get("/api/coaching/coaches/coach-mayu").status_code == 404


def test_soumission_refusee_tant_que_le_profil_est_incomplet(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    login(COACH_ID, "Coach")
    login(ADMIN_ID, "Aton")
    client.post(
        "/api/admin/coaching/coaches", json={"discord_id": COACH_ID, "display_name": "Coach"}
    )
    login(COACH_ID, "Coach")
    response = client.post("/api/coaching/coach/submit")
    assert response.status_code == 422
    assert set(response.json()["detail"]["missing"]) == {
        "headline_and_bio", "roles", "siret", "offer", "availability",
    }  # fmt: skip


def test_creation_d_un_coach_pour_un_compte_inconnu_ou_deja_coach(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    login(ADMIN_ID, "Aton")
    unknown = client.post(
        "/api/admin/coaching/coaches",
        json={"discord_id": "999999999999999999", "display_name": "X"},
    )
    assert unknown.status_code == 404
    login(COACH_ID, "Coach")
    login(ADMIN_ID, "Aton")
    body = {"discord_id": COACH_ID, "display_name": "Coach"}
    assert client.post("/api/admin/coaching/coaches", json=body).status_code == 201
    assert client.post("/api/admin/coaching/coaches", json=body).status_code == 409


def test_profil_public_expose_la_transparence_mais_pas_le_siret(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    login(STUDENT_ID, "Élève")
    [card] = client.get("/api/coaching/coaches").json()
    assert card["is_professional"] is True and card["is_cercle_member"] is False
    assert card["next_slot"] is not None
    profile = client.get("/api/coaching/coaches/coach-mayu").json()
    assert "siret" not in profile and "auto_confirm" not in profile
    assert profile["references"][0]["title"] == "Top 4 LFL2"
    assert profile["references"][0]["verified"] is False


def test_filtre_par_poste(client: TestClient, login: Callable[[str, str], None]) -> None:
    staff_setup(client, login)
    assert len(client.get("/api/coaching/coaches", params={"role": "jungle"}).json()) == 1
    assert client.get("/api/coaching/coaches", params={"role": "top"}).json() == []


def test_verification_d_une_reference_par_l_administration(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    coach = staff_setup(client, login)
    detail = client.get(f"/api/admin/coaching/coaches/{coach['id']}").json()
    reference = detail["references"][0]
    verified = client.put(
        f"/api/admin/coaching/coaches/{coach['id']}/references/{reference['id']}/verify",
        json={"verified": True},
    )
    assert verified.status_code == 200 and verified.json()["verified"] is True
    assert client.get("/api/coaching/coaches").json()[0]["verified_references"] == 1


def test_offre_payante_refusee_tant_que_le_paiement_n_est_pas_ouvert(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    login(COACH_ID, "Coach")
    response = client.post(
        "/api/coaching/coach/offers",
        json={"title": "Payante", "duration_minutes": 60, "price_cents": 2000},
    )
    assert response.status_code == 422


# --- Créneaux et réservation ---------------------------------------------------------


def test_creneaux_sur_la_grille_et_apres_le_delai_de_prevenance(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, _ = first_slot(client)
    starts = client.get(
        "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
    ).json()["starts"]
    parsed = [datetime.fromisoformat(s) for s in starts]
    assert parsed == sorted(parsed)
    assert all(p >= datetime.now(UTC) + timedelta(hours=12) for p in parsed)
    assert all(p.minute in (0, 30) and p.second == 0 for p in parsed)


def test_reservation_confirmee_puis_creneau_pris(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    created = book(client, offer_id, start, birth_date=ADULT)
    assert created.status_code == 201, created.text
    [booking] = created.json()["bookings"]
    assert booking["status"] == "confirmed" and created.json()["guardian_email_sent"] is None
    # Le créneau n'est plus proposé, et une seconde réservation est refusée.
    assert (
        start
        not in client.get(
            "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
        ).json()["starts"]
    )
    login(OTHER_STUDENT_ID, "Autre")
    taken = book(client, offer_id, start, birth_date=ADULT)
    assert taken.status_code == 409 and taken.json()["detail"]["code"] == "slot_unavailable"


def test_une_minute_hors_grille_est_refusee(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    odd = (datetime.fromisoformat(start) + timedelta(minutes=7)).isoformat()
    login(STUDENT_ID, "Élève")
    response = book(client, offer_id, odd, birth_date=ADULT)
    assert response.status_code == 409 and response.json()["detail"]["code"] == "slot_unavailable"


def test_date_de_naissance_demandee_une_fois_puis_retenue(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    assert client.get("/api/coaching/student").json()["birth_date_known"] is False
    missing = book(client, offer_id, start)
    assert missing.status_code == 422 and missing.json()["detail"]["code"] == "birth_date_required"
    assert book(client, offer_id, start, birth_date=ADULT).status_code == 201
    assert client.get("/api/coaching/student").json() == {
        "birth_date_known": True, "is_minor": False, "guardian_authorized": False, "is_coach": False,
    }  # fmt: skip


def test_trop_jeune(client: TestClient, login: Callable[[str, str], None]) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    born = (datetime.now(UTC).date() - timedelta(days=365 * 10)).isoformat()
    response = book(client, offer_id, start, birth_date=born)
    assert response.status_code == 403 and response.json()["detail"]["code"] == "too_young"


def test_un_coach_ne_reserve_pas_sa_propre_seance(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(COACH_ID, "Coach")
    response = book(client, offer_id, start, birth_date=ADULT)
    assert response.status_code == 403 and response.json()["detail"]["code"] == "own_coach"


def test_reservation_a_valider_par_le_coach(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    login(COACH_ID, "Coach")
    profile = client.get("/api/coaching/coach/profile").json()
    client.put(
        "/api/coaching/coach/profile",
        json={**profile, "auto_confirm": False, "references": [], "siret": "12345678900012"},
    )
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    [booking] = book(client, offer_id, start, birth_date=ADULT).json()["bookings"]
    assert booking["status"] == "pending_coach"
    login(COACH_ID, "Coach")
    confirmed = client.post(f"/api/coaching/coach/bookings/{booking['id']}/confirm")
    assert confirmed.status_code == 200 and confirmed.json()["status"] == "confirmed"
    assert client.post(f"/api/coaching/coach/bookings/{booking['id']}/confirm").status_code == 409


def test_refus_par_le_coach_libere_le_creneau(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    login(COACH_ID, "Coach")
    profile = client.get("/api/coaching/coach/profile").json()
    client.put(
        "/api/coaching/coach/profile",
        json={**profile, "auto_confirm": False, "references": [], "siret": "12345678900012"},
    )
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    [booking] = book(client, offer_id, start, birth_date=ADULT).json()["bookings"]
    login(COACH_ID, "Coach")
    declined = client.post(
        f"/api/coaching/coach/bookings/{booking['id']}/decline", json={"reason": "Indisponible"}
    )
    assert declined.status_code == 200 and declined.json()["status"] == "cancelled"
    assert (
        start
        in client.get(
            "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
        ).json()["starts"]
    )


def test_annulation_par_l_eleve(client: TestClient, login: Callable[[str, str], None]) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    [booking] = book(client, offer_id, start, birth_date=ADULT).json()["bookings"]
    cancelled = client.post(f"/api/coaching/bookings/{booking['id']}/cancel", json={})
    assert cancelled.status_code == 200 and cancelled.json()["cancelled_by"] == "student"
    assert client.post(f"/api/coaching/bookings/{booking['id']}/cancel", json={}).status_code == 409
    # Une autre personne ne voit ni n'annule la séance d'autrui.
    login(OTHER_STUDENT_ID, "Autre")
    assert client.post(f"/api/coaching/bookings/{booking['id']}/cancel", json={}).status_code == 404
    assert client.get("/api/coaching/bookings").json() == []


def test_le_lien_de_visio_n_est_donne_qu_une_fois_confirmee(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    login(COACH_ID, "Coach")
    profile = client.get("/api/coaching/coach/profile").json()
    client.put(
        "/api/coaching/coach/profile",
        json={
            **profile, "meeting_url": "https://discord.gg/abc", "references": [],
            "siret": "12345678900012",
        },
    )  # fmt: skip
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    [booking] = book(client, offer_id, start, birth_date=ADULT).json()["bookings"]
    assert booking["meeting_url"] == "https://discord.gg/abc"


def test_serie_de_seances(client: TestClient, login: Callable[[str, str], None]) -> None:
    staff_setup(client, login, title="Pack", series_size=3, series_interval_days=7)
    profile = client.get("/api/coaching/coaches/coach-mayu").json()
    pack = next(o for o in profile["offers"] if o["title"] == "Pack")
    start = client.get(
        "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": pack["id"]}
    ).json()["starts"][0]
    login(STUDENT_ID, "Élève")
    created = book(client, pack["id"], start, birth_date=ADULT)
    assert created.status_code == 201, created.text
    bookings = created.json()["bookings"]
    assert len(bookings) == 3 and len({b["series_id"] for b in bookings}) == 1
    days = sorted(datetime.fromisoformat(b["starts_at"]) for b in bookings)
    assert (days[1] - days[0]).days in (6, 7) and (days[2] - days[1]).days in (6, 7)


# --- Élèves mineurs ------------------------------------------------------------------


def minor_birth() -> str:
    return (datetime.now(UTC).date() - timedelta(days=365 * 16)).isoformat()


def test_mineur_sans_representant_refuse(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    response = book(client, offer_id, start, birth_date=minor_birth())
    assert response.status_code == 422 and response.json()["detail"]["code"] == "guardian_required"


def test_mineur_passe_par_l_accord_du_representant(
    client: TestClient,
    login: Callable[[str, str], None],
    guardian_mails: list[dict[str, Any]],
) -> None:
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    created = book(
        client, offer_id, start, birth_date=minor_birth(),
        guardian_name="Parent", guardian_email="parent@example.org",
    )  # fmt: skip
    assert created.status_code == 201, created.text
    [booking] = created.json()["bookings"]
    assert (
        booking["status"] == "awaiting_guardian" and created.json()["guardian_email_sent"] is True
    )
    assert booking["meeting_url"] is None
    [mail] = guardian_mails
    assert mail["to"] == "parent@example.org"
    # Le créneau est gardé pendant l'attente : personne d'autre ne peut le prendre.
    login(OTHER_STUDENT_ID, "Autre")
    assert book(client, offer_id, start, birth_date=ADULT).status_code == 409
    # Le représentant voit la demande, puis donne son accord (sans compte, par le lien).
    info = client.get(f"/api/coaching/guardian/{mail['token']}")
    assert info.status_code == 200 and info.json()["student_name"] == "Élève"
    assert info.json()["already_authorized"] is False
    assert client.post(f"/api/coaching/guardian/{mail['token']}").status_code == 200
    login(STUDENT_ID, "Élève")
    [mine] = client.get("/api/coaching/bookings").json()
    assert mine["status"] == "confirmed"
    # Un accord valable 12 mois : la réservation suivante n'en redemande pas.
    offer_id, later = [
        (offer_id, s)
        for s in client.get(
            "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
        ).json()["starts"]
    ][3]
    again = book(client, offer_id, later)
    assert again.status_code == 201 and again.json()["bookings"][0]["status"] == "confirmed"
    assert client.get("/api/coaching/student").json()["guardian_authorized"] is True


def test_lien_inconnu_ou_expire(
    client: TestClient,
    login: Callable[[str, str], None],
    guardian_mails: list[dict[str, Any]],
    db_conn: Any,
) -> None:
    assert client.get("/api/coaching/guardian/inconnu").status_code == 404
    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    book(
        client, offer_id, start, birth_date=minor_birth(),
        guardian_name="Parent", guardian_email="parent@example.org",
    )  # fmt: skip
    token = guardian_mails[0]["token"]
    db_conn.execute("UPDATE guardian_authorizations SET expires_at = now() - interval '1 hour'")
    expired = client.post(f"/api/coaching/guardian/{token}")
    assert expired.status_code == 410 and expired.json()["detail"]["code"] == "expired"


# --- Commission et tâche de fond -----------------------------------------------------


def test_la_commission_est_copiee_sur_chaque_seance(
    client: TestClient,
    login: Callable[[str, str], None],
    monkeypatch: pytest.MonkeyPatch,
    db_conn: Any,
) -> None:
    monkeypatch.setattr(coaching, "PAYMENTS_AVAILABLE", True)
    staff_setup(client, login, title="Payante", price_cents=2000)
    login(ADMIN_ID, "Aton")
    assert client.get("/api/admin/coaching/settings").json()["commission_bp"] == 1000
    offer_id = client.get("/api/coaching/coaches/coach-mayu").json()["offers"][-1]["id"]
    starts = client.get(
        "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
    ).json()["starts"]
    # Le paiement n'est pas branché : la réservation d'une offre payante reste refusée.
    monkeypatch.setattr(coaching, "PAYMENTS_AVAILABLE", False)
    login(STUDENT_ID, "Élève")
    refused = book(client, offer_id, starts[0], birth_date=ADULT)
    assert refused.status_code == 409 and refused.json()["detail"]["code"] == "payments_unavailable"
    # Avec le paiement ouvert, le taux du moment est copié ; le changer ne touche pas l'ancien.
    monkeypatch.setattr(coaching, "PAYMENTS_AVAILABLE", True)
    first = book(client, offer_id, starts[0], birth_date=ADULT).json()["bookings"][0]
    login(ADMIN_ID, "Aton")
    assert (
        client.put("/api/admin/coaching/settings", json={"commission_bp": 500}).status_code == 200
    )
    login(OTHER_STUDENT_ID, "Autre")
    second = book(client, offer_id, starts[2], birth_date=ADULT).json()["bookings"][0]
    rows = {
        str(r["id"]): r
        for r in db_conn.execute(
            "SELECT id, commission_bp, commission_cents, coach_net_cents FROM bookings"
        )
    }
    assert (rows[first["id"]]["commission_bp"], rows[first["id"]]["commission_cents"]) == (
        1000,
        200,
    )
    assert rows[first["id"]]["coach_net_cents"] == 1800
    assert (rows[second["id"]]["commission_bp"], rows[second["id"]]["commission_cents"]) == (
        500,
        100,
    )


def test_reglages_valides_et_audites(client: TestClient, login: Callable[[str, str], None]) -> None:
    login(ADMIN_ID, "Aton")
    assert (
        client.put("/api/admin/coaching/settings", json={"commission_bp": 9000}).status_code == 422
    )
    ok = client.put("/api/admin/coaching/settings", json={"commission_bp": 700, "min_age": 15})
    assert (
        ok.status_code == 200 and ok.json()["commission_bp"] == 700 and ok.json()["min_age"] == 15
    )
    log = client.get("/api/admin/audit").json()
    assert any(entry["entity_type"] == "coaching_settings" for entry in log["items"])


def test_tache_de_fond_libere_les_attentes_expirees_et_cloture(
    client: TestClient,
    login: Callable[[str, str], None],
    guardian_mails: list[dict[str, Any]],
    isolated_db_url: str,
) -> None:
    import psycopg
    from psycopg.rows import dict_row

    staff_setup(client, login)
    offer_id, start = first_slot(client)
    login(STUDENT_ID, "Élève")
    book(
        client, offer_id, start, birth_date=minor_birth(),
        guardian_name="Parent", guardian_email="parent@example.org",
    )  # fmt: skip
    with psycopg.connect(isolated_db_url, row_factory=dict_row) as conn:
        done = coaching_bookings.housekeeping(conn, now=datetime.now(UTC) + timedelta(days=3))
    assert done["expired"] == 1
    assert client.get("/api/coaching/bookings").json()[0]["cancel_reason"] == "expired"
    assert (
        start
        in client.get(
            "/api/coaching/coaches/coach-mayu/slots", params={"offer_id": offer_id}
        ).json()["starts"]
    )


# --- Adresses réservées, plan du site ------------------------------------------------


def test_une_adresse_reservee_par_le_module_n_est_jamais_un_profil(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    login(COACH_ID, "Coach")
    login(ADMIN_ID, "Aton")
    created = client.post(
        "/api/admin/coaching/coaches", json={"discord_id": COACH_ID, "display_name": "Espace"}
    )
    assert created.status_code == 201 and created.json()["slug"] == "espace-coach"
    refused = client.put(
        f"/api/admin/coaching/coaches/{created.json()['id']}", json={"slug": "mes-seances"}
    )
    assert refused.status_code == 409


def test_le_plan_du_site_liste_les_coachs_actifs(
    client: TestClient, login: Callable[[str, str], None]
) -> None:
    staff_setup(client, login)
    sitemap = client.get("/sitemap.xml").text
    assert "/coaching</loc>" in sitemap and "/coaching/coach-mayu</loc>" in sitemap
