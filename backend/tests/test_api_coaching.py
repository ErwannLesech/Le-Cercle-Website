"""
Coaching de bout en bout (PostgreSQL requis, cf. TEST_DATABASE_URL), Stripe simulé par un faux
transport httpx : visibilité, comptes connectés, réservation, paiement, webhook, expiration,
annulations, remboursements, mineurs, droits et agenda.
"""

import itertools
import json
import re
import threading
import time
from datetime import UTC, date, datetime, timedelta
from datetime import time as dtime
from typing import Any
from urllib.parse import parse_qsl
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core.config import settings
from app.services import coaching_bookings, coaching_stripe_api, coaching_tasks, users
from app.services.coaching import CoachingError
from app.services.coaching_bookings import BookingRequest

from .conftest import ADMIN_ID, requires_postgres, sign_in

pytestmark = requires_postgres

PARIS = ZoneInfo("Europe/Paris")
WEBHOOK_SECRET = "whsec_test"
COACH_ID = "333333333333333333"
COACH2_ID = "666666666666666666"
STUDENT_ID = "444444444444444444"
STUDENT2_ID = "555555555555555555"
VALID_SIRET = "73282932000074"
PARENT_TOKEN = "jeton-parent-de-test-0123456789abcdef"


class FakeStripe:
    """Faux Stripe : garde les requêtes reçues et l'état des sessions de paiement."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.sessions: dict[str, dict[str, Any]] = {}
        self.accounts = 0
        self.refunds = 0
        self.charges_enabled = True
        self.fail_refunds = False
        self.fail_checkout = False

    def calls(self, method: str, pattern: str) -> list[dict[str, Any]]:
        return [
            r for r in self.requests if r["method"] == method and re.fullmatch(pattern, r["path"])
        ]

    def pay(self, session_id: str) -> None:
        self.sessions[session_id]["payment_status"] = "paid"
        self.sessions[session_id]["status"] = "complete"

    def event_session(self, session_id: str) -> dict[str, Any]:
        session = self.sessions[session_id]
        return {**session, "payment_intent": f"pi_{session_id}", "object": "checkout.session"}

    def handler(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        data = (
            dict(parse_qsl(request.content.decode()))
            if method == "POST"
            else dict(request.url.params)
        )
        self.requests.append(
            {"method": method, "path": path, "headers": dict(request.headers), "data": data}
        )
        if path == "/v1/accounts" and method == "POST":
            self.accounts += 1
            return httpx.Response(
                200,
                json={
                    "id": f"acct_{self.accounts}",
                    "charges_enabled": False,
                    "payouts_enabled": False,
                    "details_submitted": False,
                    "requirements": {"currently_due": ["individual.id_number"]},
                },
            )
        if path == "/v1/account_links":
            return httpx.Response(200, json={"url": "https://connect.stripe.test/setup"})
        if path.endswith("/login_links"):
            return httpx.Response(200, json={"url": "https://connect.stripe.test/express"})
        if path.startswith("/v1/accounts/") and method == "GET":
            account = path.rsplit("/", 1)[1]
            return httpx.Response(
                200,
                json={
                    "id": account,
                    "charges_enabled": self.charges_enabled,
                    "payouts_enabled": self.charges_enabled,
                    "details_submitted": True,
                    "requirements": {"currently_due": []},
                },
            )
        if path == "/v1/checkout/sessions" and method == "POST":
            if self.fail_checkout:
                return httpx.Response(500, json={"error": {"message": "panne"}})
            session_id = f"cs_test_{len(self.sessions) + 1}"
            self.sessions[session_id] = {
                "id": session_id,
                "payment_status": "unpaid",
                "status": "open",
                "metadata": {"booking_id": data["metadata[booking_id]"]},
                "client_reference_id": data["client_reference_id"],
                "amount_total": int(data["line_items[0][price_data][unit_amount]"]),
            }
            return httpx.Response(
                200, json={"id": session_id, "url": f"https://checkout.stripe.test/{session_id}"}
            )
        match = re.fullmatch(r"/v1/checkout/sessions/([^/]+)/expire", path)
        if match:
            session = self.sessions[match.group(1)]
            if session["status"] != "open":
                return httpx.Response(400, json={"error": {"message": "session non ouverte"}})
            session["status"] = "expired"
            return httpx.Response(200, json=session)
        match = re.fullmatch(r"/v1/checkout/sessions/([^/]+)", path)
        if match and method == "GET":
            session_id = match.group(1)
            session = self.sessions[session_id]
            return httpx.Response(
                200,
                json={
                    **session,
                    "payment_intent": {
                        "id": f"pi_{session_id}",
                        "latest_charge": {
                            "id": f"ch_{session_id}",
                            "application_fee": f"fee_{session_id}",
                        },
                    },
                },
            )
        if path == "/v1/refunds":
            if self.fail_refunds:
                return httpx.Response(400, json={"error": {"message": "solde insuffisant"}})
            self.refunds += 1
            return httpx.Response(200, json={"id": f"re_{self.refunds}", "status": "succeeded"})
        return httpx.Response(404, json={"error": {"message": f"inconnu {method} {path}"}})


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeStripe:
    stripe = FakeStripe()
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_cle")
    monkeypatch.setattr(settings, "stripe_connect_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(coaching_stripe_api, "_transport", httpx.MockTransport(stripe.handler))
    tokens = itertools.count()
    monkeypatch.setattr(
        coaching_bookings,
        "new_token",
        lambda: PARENT_TOKEN if (n := next(tokens)) == 0 else f"{PARENT_TOKEN}-{n}",
    )
    return stripe


def send_event(
    client: TestClient,
    kind: str,
    obj: dict[str, Any],
    *,
    account: str | None = "acct_1",
    event_id: str | None = None,
    secret: str = WEBHOOK_SECRET,
) -> httpx.Response:
    event = {
        "id": event_id or f"evt_{uuid4().hex}",
        "type": kind,
        "account": account,
        "data": {"object": obj},
    }
    payload = json.dumps(event).encode()
    header = coaching_stripe_api.sign_payload(payload, secret, int(time.time()))
    return client.post(
        "/api/coaching/stripe/webhook",
        content=payload,
        headers={"Stripe-Signature": header, "Content-Type": "application/json"},
    )


def local_start(days: int, hour: int, minute: int = 0) -> datetime:
    """Départ à `hour` (heure de Paris), dans `days` jours."""
    day = datetime.now(PARIS).date() + timedelta(days=days)
    return datetime.combine(day, dtime(hour, minute), tzinfo=PARIS).astimezone(UTC)


def whole_week(monday: date) -> list[dict[str, Any]]:
    """Les sept jours de la semaine, de 06:00 à 24:00."""
    return [
        {
            "date_local": (monday + timedelta(days=d)).isoformat(),
            "start_local": 360,
            "end_local": 1440,
        }
        for d in range(7)
    ]


def make_coach(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    *,
    discord_id: str = COACH_ID,
    name: str = "Kairo",
    slug: str = "kairo",
    account_index: int = 1,
    activate: bool = True,
) -> dict[str, Any]:
    sign_in(client, monkeypatch, discord_id, name)
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    [user] = [
        u
        for u in client.get("/api/admin/coaching/users", params={"q": name}).json()
        if u["display_name"] == name
    ]
    created = client.post(
        "/api/admin/coaching/coaches",
        json={"user_id": user["id"], "slug": slug, "email": f"{slug}@example.com"},
    )
    assert created.status_code == 201, created.text
    coach_id = created.json()["coach"]["id"]
    account = f"acct_{account_index}"
    assert (
        send_event(
            client,
            "account.updated",
            {
                "id": account,
                "charges_enabled": True,
                "payouts_enabled": True,
                "details_submitted": True,
                "requirements": {"currently_due": []},
            },
            account=account,
        ).status_code
        == 200
    )
    sign_in(client, monkeypatch, discord_id, name)
    profile = client.put(
        "/api/coaching/coach/me",
        json={
            "display_name": name,
            "bio": "Ancien joueur pro.",
            "photo_url": "https://img.example/p.png",
            "siret": VALID_SIRET,
            "discord_private": f"{slug}#0001",
            "visio_url": "https://meet.example/x",
            "roles": ["mid"],
            "languages": ["fr"],
        },
    )
    assert profile.status_code == 200, profile.text
    offer = client.post(
        "/api/coaching/coach/offers",
        json={"title": "Analyse de replay", "duration_minutes": 60, "price_cents": 2500},
    )
    assert offer.status_code == 201, offer.text
    # Semaine en cours (les jours passés ne sont pas enregistrés) et semaine prochaine, recopiée
    # sur les deux suivantes.
    monday = datetime.now(PARIS).date() - timedelta(days=datetime.now(PARIS).weekday())
    for week_start in (monday, monday + timedelta(weeks=1)):
        week = client.put(
            "/api/coaching/coach/availability/week",
            json={"week": week_start.isoformat(), "slots": whole_week(week_start)},
        )
        assert week.status_code == 200, week.text
    copied = client.post(
        "/api/coaching/coach/availability/copy",
        json={
            "from_week": (monday + timedelta(weeks=1)).isoformat(),
            "to_weeks": [(monday + timedelta(weeks=n)).isoformat() for n in (2, 3)],
        },
    )
    assert copied.status_code == 200 and copied.json()["copied"] == 2, copied.text
    if activate:
        sign_in(client, monkeypatch, ADMIN_ID, "Aton")
        assert (
            client.put(
                f"/api/admin/coaching/coaches/{coach_id}/status", json={"status": "active"}
            ).status_code
            == 200
        )
    return {
        "id": coach_id,
        "slug": slug,
        "offer_id": offer.json()["id"],
        "account": account,
        "discord_id": discord_id,
        "name": name,
    }


@pytest.fixture
def coach(client: TestClient, monkeypatch: pytest.MonkeyPatch, fake: FakeStripe) -> dict[str, Any]:
    return make_coach(client, monkeypatch)


def booking_payload(coach: dict[str, Any], start: datetime, **overrides: Any) -> dict[str, Any]:
    return {
        "coach_slug": coach["slug"],
        "offer_id": coach["offer_id"],
        "starts_at": start.isoformat(),
        "accept_terms": True,
        "no_account_sharing": True,
        "lol_account": True,
        "withdrawal_ack": True,
        "birth_date": "1995-03-10",
        **overrides,
    }


def book(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    start: datetime,
    *,
    student: str = STUDENT_ID,
    name: str = "Élève",
    **overrides: Any,
) -> httpx.Response:
    sign_in(client, monkeypatch, student, name)
    return client.post("/api/coaching/bookings", json=booking_payload(coach, start, **overrides))


def session_of(fake: FakeStripe, booking_id: str) -> str:
    return [sid for sid, s in fake.sessions.items() if s["metadata"]["booking_id"] == booking_id][
        -1
    ]


def pay_by_webhook(
    client: TestClient, fake: FakeStripe, booking_id: str, account: str = "acct_1"
) -> httpx.Response:
    session_id = session_of(fake, booking_id)
    fake.pay(session_id)
    return send_event(
        client, "checkout.session.completed", fake.event_session(session_id), account=account
    )


def confirmed_booking(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    start: datetime,
    **kwargs: Any,
) -> str:
    response = book(client, monkeypatch, coach, start, **kwargs)
    assert response.status_code == 201, response.text
    booking_id = response.json()["id"]
    assert pay_by_webhook(client, fake, booking_id, coach["account"]).status_code == 200
    return booking_id


def cell_state(calendar: dict[str, Any], start: datetime) -> str:
    for cell in calendar["cells"]:
        if datetime.fromisoformat(cell["start"]) == start:
            return cell["state"]
    return "closed"


def calendar_of(client: TestClient, coach: dict[str, Any], start: datetime) -> dict[str, Any]:
    response = client.get(
        f"/api/coaching/coaches/{coach['slug']}/calendar",
        params={
            "week": start.astimezone(PARIS).date().isoformat(),
            "offer_id": coach["offer_id"],
            "tz": "Europe/Paris",
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def run_tasks(isolated_db_url: str) -> None:
    with psycopg.connect(isolated_db_url, row_factory=dict_row) as conn:
        coaching_tasks._last_purge = 0.0
        coaching_tasks.run_once(conn)


# --- Visibilité ------------------------------------------------------------------------------


def test_coaching_ouvert_a_tous_et_dans_le_plan_du_site(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, fake: FakeStripe
) -> None:
    make_coach(client, monkeypatch)
    client.post("/api/auth/logout")
    client.cookies.clear()
    assert client.get("/api/coaching/info").status_code == 200
    assert client.get("/api/coaching/coaches").status_code == 200
    assert "/coaching" in client.get("/sitemap.xml").text
    # Réserver demande un compte.
    assert client.get("/api/coaching/me").status_code == 401


def _admin_audit(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client.get("/api/admin/coaching/audit").json()["items"]


def test_plan_du_site_seulement_si_public_et_coachs_actifs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, coach: dict[str, Any]
) -> None:
    make_coach(
        client,
        monkeypatch,
        discord_id=COACH2_ID,
        name="Brouillon",
        slug="brouillon",
        account_index=2,
        activate=False,
    )
    xml = client.get("/sitemap.xml").text
    assert "/coaching</loc>" in xml and "/coaching/kairo</loc>" in xml
    assert "/coaching/brouillon" not in xml


# --- Coachs et Stripe Connect ----------------------------------------------------------------


def test_creation_du_coach_compte_stripe_et_inscription(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, fake: FakeStripe
) -> None:
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    [user] = client.get("/api/admin/coaching/users", params={"q": "Kairo"}).json()
    created = client.post(
        "/api/admin/coaching/coaches",
        json={"user_id": user["id"], "slug": "kairo", "email": "k@example.com"},
    )
    assert created.status_code == 201 and created.json()["stripe_error"] is None
    [account_call] = fake.calls("POST", "/v1/accounts")
    assert account_call["data"]["controller[fees][payer]"] == "application"
    assert account_call["data"]["email"] == "k@example.com"
    assert created.json()["coach"]["status"] == "draft"
    # Le coach configure ses paiements puis revient de Stripe.
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    link = client.post("/api/coaching/coach/stripe/onboarding")
    assert link.status_code == 200 and link.json()["url"].startswith("https://connect.stripe.test")
    assert fake.calls("POST", "/v1/account_links")[0]["data"]["return_url"].endswith(
        "onglet=paiements&stripe=retour"
    )
    assert len(fake.calls("POST", "/v1/accounts")) == 1  # jamais un deuxième compte
    refreshed = client.post("/api/coaching/coach/stripe/refresh").json()["coach"]["stripe"]
    assert refreshed["charges_enabled"] is True and refreshed["requirements_due"] == []
    assert client.post("/api/coaching/coach/stripe/dashboard").json()["url"].endswith("/express")
    actions = [e["action"] for e in _admin_audit(client, monkeypatch)]
    assert "coach.create" in actions and "stripe_account.create" in actions


def test_coach_non_pret_non_reservable(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, fake: FakeStripe
) -> None:
    coach = make_coach(client, monkeypatch)
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    send_event(
        client,
        "account.updated",
        {
            "id": "acct_1",
            "charges_enabled": False,
            "requirements": {"currently_due": ["external_account"]},
        },
    )
    profile = client.get("/api/coaching/coaches/kairo").json()
    assert profile["bookable"] is False
    assert client.get("/api/coaching/coaches").json() == []  # liste : réservables seulement
    response = book(client, monkeypatch, coach, local_start(3, 10))
    assert response.status_code == 409 and response.json()["code"] == "coach_not_ready"


def test_profil_public_pour_qui_joueurs_prerequis_et_liens(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    db_conn: psycopg.Connection,
) -> None:
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    current = client.get("/api/coaching/coach/me").json()["coach"]
    keep = {
        k: current[k]
        for k in (
            "display_name",
            "bio",
            "photo_url",
            "siret",
            "discord_private",
            "visio_url",
            "roles",
            "languages",
        )
    }
    saved = client.put(
        "/api/coaching/coach/me",
        json={
            **keep,
            "audience": ["Ranked", "ranked", " Tournois amateurs "],
            "players_coached": ["Kamiloo (KC Blue)"],
            "prerequisites": "  Un compte League of Legends actif.  ",
            "links": [{"kind": "instagram", "url": "https://www.instagram.com/kairo"}],
        },
    )
    assert saved.status_code == 200, saved.text
    public = client.get("/api/coaching/coaches/kairo").json()
    assert public["audience"] == ["Ranked", "Tournois amateurs"]
    assert public["players_coached"] == ["Kamiloo (KC Blue)"]
    assert public["prerequisites"] == "Un compte League of Legends actif."
    assert public["links"] == [{"kind": "instagram", "url": "https://www.instagram.com/kairo"}]
    refused = client.put(
        "/api/coaching/coach/me",
        json={**keep, "links": [{"kind": "website", "url": "javascript:alert(1)"}]},
    )
    assert refused.status_code == 422
    # Sans photo choisie : la photo Discord du compte.
    db_conn.execute(
        "UPDATE users SET avatar_url = 'https://cdn.discordapp.com/avatars/1/a.png' "
        "WHERE id = (SELECT user_id FROM coaches WHERE slug = 'kairo')"
    )
    db_conn.commit()
    assert client.put("/api/coaching/coach/me", json={**keep, "photo_url": None}).status_code == 200
    me = client.get("/api/coaching/coach/me").json()["coach"]
    assert me["photo_url"] is None and me["account_avatar"].endswith("/a.png")
    assert "profile" not in me["missing"]
    public = client.get("/api/coaching/coaches/kairo").json()
    assert public["photo_url"] == "https://cdn.discordapp.com/avatars/1/a.png"


# --- Réservation et paiement ----------------------------------------------------------------


def test_reservation_paiement_et_confirmation_par_webhook(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    start = local_start(3, 10)
    response = book(client, monkeypatch, coach, start, note="Je joue mid", participants=[])
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["status"] == "pending_payment" and body["checkout_url"].startswith(
        "https://checkout.stripe.test/"
    )
    [checkout] = fake.calls("POST", "/v1/checkout/sessions")
    assert checkout["headers"]["stripe-account"] == "acct_1"
    assert checkout["headers"]["idempotency-key"] == f"booking-{body['id']}-checkout-1"
    assert checkout["data"]["payment_intent_data[application_fee_amount]"] == "250"
    assert checkout["headers"]["stripe-version"] == settings.stripe_api_version
    # Coordonnées invisibles avant paiement.
    assert client.get(f"/api/coaching/bookings/{body['id']}").json()["coach_contact"] is None
    # Un autre élève voit le créneau hachuré, non réservable.
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    other = calendar_of(client, coach, start)
    assert cell_state(other, start) == "holding"
    assert start.isoformat().replace("+00:00", "Z") not in json.dumps(other["starts"]) and all(
        datetime.fromisoformat(s) != start for s in other["starts"]
    )
    taken = client.post("/api/coaching/bookings", json=booking_payload(coach, start))
    assert taken.status_code == 409 and taken.json()["code"] == "slot_taken"

    assert pay_by_webhook(client, fake, body["id"]).json() == {"received": True}
    row = db_conn.execute(
        "SELECT status, price_cents, commission_cents, coach_net_cents, commission_bps FROM bookings WHERE id = %s",
        (body["id"],),
    ).fetchone()
    assert row == {
        "status": "confirmed",
        "price_cents": 2500,
        "commission_cents": 250,
        "coach_net_cents": 2250,
        "commission_bps": 1000,
    }
    payment = db_conn.execute(
        "SELECT payment_intent_id, charge_id, application_fee_id, amount_cents, commission_cents FROM payments"
    ).fetchone()
    assert (
        payment["payment_intent_id"].startswith("pi_cs_test")
        and payment["charge_id"].startswith("ch_")
        and payment["application_fee_id"].startswith("fee_")
    )
    assert (payment["amount_cents"], payment["commission_cents"]) == (2500, 250)
    assert cell_state(calendar_of(client, coach, start), start) == "booked"
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    detail = client.get(f"/api/coaching/bookings/{body['id']}").json()
    assert detail["status"] == "confirmed" and detail["coach_contact"] == {
        "discord": "kairo#0001",
        "visio_url": "https://meet.example/x",
    }
    assert cell_state(calendar_of(client, coach, start), start) == "mine"
    ics = client.get(f"/api/coaching/bookings/{body['id']}/ics")
    assert ics.status_code == 200 and "BEGIN:VEVENT" in ics.text and "DTSTART:" in ics.text


def test_webhook_rejoue_un_seul_effet_et_signature_invalide(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = book(client, monkeypatch, coach, local_start(3, 11)).json()["id"]
    session_id = session_of(fake, booking_id)
    fake.pay(session_id)
    events_before = db_conn.execute("SELECT count(*) AS n FROM stripe_events").fetchone()["n"]
    bad = send_event(
        client, "checkout.session.completed", fake.event_session(session_id), secret="whsec_faux"
    )
    assert bad.status_code == 400
    assert db_conn.execute("SELECT status FROM bookings").fetchone()["status"] == "pending_payment"
    assert (
        db_conn.execute("SELECT count(*) AS n FROM stripe_events").fetchone()["n"] == events_before
    )
    event_id = f"evt_{uuid4().hex}"
    first = send_event(
        client, "checkout.session.completed", fake.event_session(session_id), event_id=event_id
    )
    second = send_event(
        client, "checkout.session.completed", fake.event_session(session_id), event_id=event_id
    )
    assert first.json() == {"received": True} and second.json() == {
        "received": True,
        "duplicate": True,
    }
    other = send_event(
        client, "checkout.session.completed", fake.event_session(session_id)
    )  # autre id, même paiement
    assert other.status_code == 200
    assert db_conn.execute("SELECT count(*) AS n FROM payments").fetchone()["n"] == 1
    assert send_event(client, "customer.created", {"id": "cus_1"}).json() == {
        "received": True,
        "ignored": True,
    }


def test_confirmation_par_relecture_au_retour_de_stripe(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, coach: dict[str, Any], fake: FakeStripe
) -> None:
    booking_id = book(client, monkeypatch, coach, local_start(3, 12)).json()["id"]
    session_id = session_of(fake, booking_id)
    pending = client.get(
        f"/api/coaching/bookings/{booking_id}", params={"session_id": session_id}
    ).json()
    assert pending["status"] == "pending_payment"  # pas encore payé
    fake.pay(session_id)
    confirmed = client.get(
        f"/api/coaching/bookings/{booking_id}", params={"session_id": session_id}
    ).json()
    assert confirmed["status"] == "confirmed" and confirmed["coach_contact"] is not None


def test_echec_de_stripe_a_la_reservation(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    fake.fail_checkout = True
    response = book(client, monkeypatch, coach, local_start(3, 13))
    assert response.status_code == 502 and response.json()["code"] == "payment_unavailable"
    assert db_conn.execute("SELECT status FROM bookings").fetchone()["status"] == "expired"


def test_expiration_libere_le_creneau(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
    isolated_db_url: str,
) -> None:
    start = local_start(3, 14)
    booking_id = book(client, monkeypatch, coach, start).json()["id"]
    db_conn.execute("UPDATE bookings SET hold_expires_at = now() - interval '1 minute'")
    run_tasks(isolated_db_url)
    assert db_conn.execute("SELECT status FROM bookings").fetchone()["status"] == "expired"
    assert fake.calls("POST", r"/v1/checkout/sessions/[^/]+/expire")
    assert fake.sessions[session_of(fake, booking_id)]["status"] == "expired"
    assert cell_state(calendar_of(client, coach, start), start) == "free"


def test_paiement_apres_expiration(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    # Créneau encore libre : la séance est confirmée.
    free_id = book(client, monkeypatch, coach, local_start(3, 15)).json()["id"]
    db_conn.execute("UPDATE bookings SET status = 'expired' WHERE id = %s", (free_id,))
    pay_by_webhook(client, fake, free_id)
    assert (
        db_conn.execute("SELECT status FROM bookings WHERE id = %s", (free_id,)).fetchone()[
            "status"
        ]
        == "confirmed"
    )
    # Créneau repris entre-temps : remboursement intégral automatique.
    start = local_start(3, 17)
    late_id = book(client, monkeypatch, coach, start).json()["id"]
    db_conn.execute("UPDATE bookings SET status = 'expired' WHERE id = %s", (late_id,))
    assert (
        book(client, monkeypatch, coach, start, student=STUDENT2_ID, name="Autre").status_code
        == 201
    )
    pay_by_webhook(client, fake, late_id)
    assert (
        db_conn.execute("SELECT status FROM bookings WHERE id = %s", (late_id,)).fetchone()[
            "status"
        ]
        == "expired"
    )
    refund = db_conn.execute("SELECT initiated_by, amount_cents, status FROM refunds").fetchone()
    assert refund == {"initiated_by": "system", "amount_cents": 2500, "status": "succeeded"}
    [call] = fake.calls("POST", "/v1/refunds")
    assert call["data"]["refund_application_fee"] == "true" and "amount" not in call["data"]


def test_deux_reservations_simultanees_une_seule_reussit(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    isolated_db_url: str,
) -> None:
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    start = local_start(4, 10)
    barrier = threading.Barrier(2)
    results: list[str] = []

    def attempt(discord_id: str) -> None:
        with psycopg.connect(isolated_db_url, row_factory=dict_row) as conn:
            user = users.get_by_discord_id(conn, discord_id)
            assert user is not None
            barrier.wait()
            try:
                coaching_bookings.create_booking(
                    conn,
                    user,
                    "kairo",
                    BookingRequest(
                        offer_id=coach["offer_id"],
                        starts_at=start,
                        accept_terms=True,
                        no_account_sharing=True,
                        lol_account=True,
                        withdrawal_ack=True,
                        birth_date=date(1995, 1, 1),
                    ),
                    base_url="http://test",
                )
                results.append("ok")
            except CoachingError as error:
                results.append(error.code)

    threads = [threading.Thread(target=attempt, args=(d,)) for d in (STUDENT_ID, STUDENT2_ID)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == ["ok", "slot_taken"]


# --- Règles côté élève ------------------------------------------------------------------------


def test_chevauchement_maximum_auto_reservation_et_moins_de_13_ans(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    other = make_coach(
        client, monkeypatch, discord_id=COACH2_ID, name="Brume", slug="brume", account_index=2
    )
    start = local_start(3, 10)
    assert book(client, monkeypatch, coach, start).status_code == 201
    overlap = book(client, monkeypatch, other, start + timedelta(minutes=30))
    assert overlap.status_code == 409 and overlap.json()["code"] == "student_overlap"
    # Plafond de séances à venir.
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    cfg = client.get("/api/admin/coaching/settings").json()
    client.put(
        "/api/admin/coaching/settings",
        json={
            **{
                k: cfg[k]
                for k in (
                    "commission_bps",
                    "min_price_cents",
                    "max_price_cents",
                    "booking_horizon_days",
                    "min_notice_hours",
                    "refund_deadline_hours",
                    "hold_minutes",
                    "parent_hold_hours",
                )
            },
            "max_upcoming_per_student": 1,
        },
    )
    too_many = book(client, monkeypatch, other, local_start(5, 10))
    assert too_many.status_code == 409 and too_many.json()["code"] == "too_many_upcoming"
    # Le coach chez lui-même.
    self_booking = book(
        client, monkeypatch, coach, local_start(6, 10), student=COACH_ID, name="Kairo"
    )
    assert self_booking.status_code == 403 and self_booking.json()["code"] == "self_booking"
    # Moins de 13 ans : refus, et la date de naissance n'est pas conservée.
    young = book(
        client,
        monkeypatch,
        coach,
        local_start(6, 12),
        student="777777777777777777",
        name="Petit",
        birth_date=(datetime.now(UTC).date() - timedelta(days=12 * 365)).isoformat(),
    )
    assert young.status_code == 403 and young.json()["code"] == "too_young"
    assert db_conn.execute("SELECT count(*) AS n FROM student_profiles").fetchone()["n"] == 1
    # Cases obligatoires.
    missing = book(
        client,
        monkeypatch,
        coach,
        local_start(6, 14),
        student="888888888888888888",
        name="Pressé",
        withdrawal_ack=False,
    )
    assert missing.status_code == 422 and missing.json()["code"] == "acks_required"


def test_case_non_remboursable_obligatoire_a_moins_de_24h(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    # Entre 13 h et 23 h d'ici, dans l'agenda du coach (06:00-24:00, heure de Paris).
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    start = next(
        now + timedelta(hours=h)
        for h in range(13, 24)
        if 6 <= (now + timedelta(hours=h)).astimezone(PARIS).hour <= 22
    )
    refused = book(client, monkeypatch, coach, start)
    assert refused.status_code == 422 and refused.json()["code"] == "non_refundable_ack_required"
    accepted = book(client, monkeypatch, coach, start, non_refundable_ack=True)
    assert accepted.status_code == 201, accepted.text
    assert (
        db_conn.execute("SELECT non_refundable_ack FROM bookings").fetchone()["non_refundable_ack"]
        is True
    )


# --- Annulations et remboursements ------------------------------------------------------------


def test_annulation_eleve_a_plus_de_24h_remboursee(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 10))
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    cancelled = client.post(f"/api/coaching/bookings/{booking_id}/cancel").json()
    assert cancelled["status"] == "cancelled_student" and cancelled["amount_refunded_cents"] == 2500
    [call] = fake.calls("POST", "/v1/refunds")
    assert (
        call["data"]["refund_application_fee"] == "true"
        and call["data"]["metadata[booking_id]"] == booking_id
    )
    assert call["headers"]["stripe-account"] == "acct_1" and call["headers"][
        "idempotency-key"
    ].startswith("refund-")
    refund = db_conn.execute(
        "SELECT initiated_by, commission_refunded_cents FROM refunds"
    ).fetchone()
    assert refund == {"initiated_by": "student", "commission_refunded_cents": 250}


def test_annulation_eleve_a_moins_de_24h_sans_remboursement(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 11))
    db_conn.execute("UPDATE bookings SET refundable_until = now() - interval '1 minute'")
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    cancelled = client.post(f"/api/coaching/bookings/{booking_id}/cancel").json()
    assert cancelled["status"] == "cancelled_student" and cancelled["amount_refunded_cents"] == 0
    assert fake.calls("POST", "/v1/refunds") == []


def test_annulation_par_le_coach_remboursee(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, coach: dict[str, Any], fake: FakeStripe
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 12))
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    cancelled = client.post(
        f"/api/coaching/coach/bookings/{booking_id}/cancel", json={"reason": "Malade"}
    ).json()
    assert cancelled["status"] == "cancelled_coach" and cancelled["amount_refunded_cents"] == 2500
    assert len(fake.calls("POST", "/v1/refunds")) == 1
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    [row] = client.get("/api/admin/coaching/coaches").json()
    assert row["coach_cancellations"] == 1


def test_remboursement_partiel_par_l_administration(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 13))
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    [payment] = client.get("/api/admin/coaching/payments").json()
    refund = client.post(
        f"/api/admin/coaching/payments/{payment['id']}/refund",
        json={"amount_cents": 1000, "reason": "Geste commercial"},
    )
    assert refund.status_code == 200, refund.text
    assert refund.json()["commission_refunded_cents"] == 100
    [call] = fake.calls("POST", "/v1/refunds")
    assert call["data"]["amount"] == "1000" and call["data"]["refund_application_fee"] == "true"
    too_much = client.post(
        f"/api/admin/coaching/payments/{payment['id']}/refund",
        json={"amount_cents": 2000, "reason": "x"},
    )
    assert too_much.status_code == 422
    assert db_conn.execute("SELECT status, amount_refunded_cents FROM payments").fetchone() == {
        "status": "partially_refunded",
        "amount_refunded_cents": 1000,
    }
    assert "refund.create" in [
        e["action"] for e in client.get("/api/admin/coaching/audit").json()["items"]
    ]
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    assert (
        client.get(f"/api/coaching/bookings/{booking_id}").json()["amount_refunded_cents"] == 1000
    )
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    [paid] = client.get("/api/coaching/coach/payments").json()
    assert paid["refunds"][0]["amount_cents"] == 1000


def test_annulation_admin_motif_obligatoire_et_remboursement_refuse(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 14))
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    assert (
        client.post(
            f"/api/admin/coaching/bookings/{booking_id}/cancel", json={"reason": ""}
        ).status_code
        == 422
    )
    fake.fail_refunds = True
    failed = client.post(
        f"/api/admin/coaching/bookings/{booking_id}/cancel", json={"reason": "Litige"}
    )
    assert failed.status_code == 502 and failed.json()["code"] == "refund_failed"
    refund = db_conn.execute("SELECT id, status FROM refunds").fetchone()
    assert refund["status"] == "failed"
    fake.fail_refunds = False
    retried = client.post(f"/api/admin/coaching/refunds/{refund['id']}/retry")
    assert retried.status_code == 200 and retried.json()["status"] == "succeeded"
    keys = {c["headers"]["idempotency-key"] for c in fake.calls("POST", "/v1/refunds")}
    assert keys == {f"refund-{refund['id']}"}  # même clé : jamais deux remboursements


def test_cloture_absence_et_compte_rendu(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 15))
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    early = client.post(
        f"/api/coaching/coach/bookings/{booking_id}/close", json={"outcome": "completed"}
    )
    assert early.status_code == 409 and early.json()["code"] == "not_started"
    db_conn.execute(
        "UPDATE bookings SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour'"
    )
    closed = client.post(
        f"/api/coaching/coach/bookings/{booking_id}/close",
        json={"outcome": "completed", "report": "Bon travail sur les vagues."},
    )
    assert closed.json()["status"] == "completed"
    sign_in(client, monkeypatch, STUDENT_ID, "Élève")
    assert (
        client.get(f"/api/coaching/bookings/{booking_id}").json()["coach_report"]
        == "Bon travail sur les vagues."
    )
    reported = client.post(f"/api/coaching/bookings/{booking_id}/report-no-show")
    assert reported.json()["no_show_reported_at"] is not None
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    validated = client.post(f"/api/admin/coaching/bookings/{booking_id}/no-show-coach").json()
    assert validated["status"] == "no_show_coach" and validated["amount_refunded_cents"] == 2500


# --- Mineurs ----------------------------------------------------------------------------------


def minor_birth() -> str:
    today = datetime.now(UTC).date()
    return date(today.year - 15, 1, 1).isoformat()


def test_mineur_accord_explicite_puis_paiement_par_le_representant(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    start = local_start(4, 10)
    missing = book(client, monkeypatch, coach, start, birth_date=minor_birth())
    assert missing.status_code == 422 and missing.json()["code"] == "parent_email_required"
    created = book(client, monkeypatch, coach, start, parent_email="Parent@Example.com")
    assert created.status_code == 201, created.text
    body = created.json()
    assert (
        body["status"] == "pending_parent"
        and body["payer_kind"] == "parent"
        and body["checkout_url"] is None
    )
    assert fake.calls("POST", "/v1/checkout/sessions") == []
    hold = datetime.fromisoformat(body["hold_expires_at"])
    assert timedelta(hours=47) < hold - datetime.now(UTC) <= timedelta(hours=48)
    consent = db_conn.execute(
        "SELECT parent_email, token_hash, accepted_at FROM parental_consents"
    ).fetchone()
    assert consent["parent_email"] == "parent@example.com" and consent["accepted_at"] is None
    assert consent["token_hash"] != PARENT_TOKEN and len(consent["token_hash"]) == 64
    # Le créneau est hachuré pour les autres.
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    assert cell_state(calendar_of(client, coach, start), start) == "holding"

    client.cookies.clear()  # le représentant n'a pas de compte
    page = client.get(f"/api/coaching/accord/{PARENT_TOKEN}")
    assert (
        page.status_code == 200 and page.json()["accepted_at"] is None
    )  # ouvrir n'est pas accepter
    assert (
        db_conn.execute("SELECT accepted_at FROM parental_consents").fetchone()["accepted_at"]
        is None
    )
    early = client.post(f"/api/coaching/accord/{PARENT_TOKEN}/checkout")
    assert early.status_code == 409 and early.json()["code"] == "consent_required"
    assert (
        client.post(
            f"/api/coaching/accord/{PARENT_TOKEN}/accept", json={"accept": False}
        ).status_code
        == 422
    )
    accepted = client.post(
        f"/api/coaching/accord/{PARENT_TOKEN}/accept", json={"accept": True}
    ).json()
    assert accepted["status"] == "pending_payment" and accepted["consent_valid_until"] is not None
    proof = db_conn.execute(
        "SELECT accepted_ip_hash, terms_version, valid_until FROM parental_consents"
    ).fetchone()
    assert proof["accepted_ip_hash"] and proof["terms_version"] == settings.terms_version
    first = client.post(f"/api/coaching/accord/{PARENT_TOKEN}/checkout").json()["checkout_url"]
    second = client.post(f"/api/coaching/accord/{PARENT_TOKEN}/checkout").json()[
        "checkout_url"
    ]  # relance
    assert first != second
    keys = [c["headers"]["idempotency-key"] for c in fake.calls("POST", "/v1/checkout/sessions")]
    assert keys == [f"booking-{body['id']}-checkout-1", f"booking-{body['id']}-checkout-2"]
    assert fake.calls("POST", "/v1/checkout/sessions")[0]["data"]["success_url"].startswith("http")
    session_id = session_of(fake, body["id"])
    fake.pay(session_id)
    synced = client.post(
        f"/api/coaching/accord/{PARENT_TOKEN}/sync", params={"session_id": session_id}
    ).json()
    assert synced["status"] == "confirmed"
    assert db_conn.execute("SELECT payer_kind FROM bookings").fetchone()["payer_kind"] == "parent"
    # Accord valable 12 mois : la réservation suivante attend directement le paiement du représentant.
    again = book(client, monkeypatch, coach, local_start(6, 10))
    assert again.json()["status"] == "pending_payment" and again.json()["checkout_url"] is None
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    [seen] = [b for b in client.get("/api/coaching/coach/bookings").json() if b["id"] == body["id"]]
    assert seen["minor"] is True and "birth_date" not in json.dumps(seen)


def test_mineur_expiration_48h_et_purge_a_30_jours(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
    isolated_db_url: str,
) -> None:
    created = book(
        client,
        monkeypatch,
        coach,
        local_start(4, 11),
        birth_date=minor_birth(),
        parent_email="parent@example.com",
    )
    assert created.status_code == 201
    db_conn.execute("UPDATE bookings SET hold_expires_at = now() - interval '1 minute'")
    db_conn.execute("UPDATE parental_consents SET expires_at = now() - interval '1 minute'")
    run_tasks(isolated_db_url)
    assert db_conn.execute("SELECT status FROM bookings").fetchone()["status"] == "expired"
    client.cookies.clear()
    assert (
        client.post(
            f"/api/coaching/accord/{PARENT_TOKEN}/accept", json={"accept": True}
        ).status_code
        == 410
    )
    assert db_conn.execute("SELECT count(*) AS n FROM parental_consents").fetchone()["n"] == 1
    db_conn.execute("UPDATE parental_consents SET expires_at = now() - interval '31 days'")
    run_tasks(isolated_db_url)
    assert db_conn.execute("SELECT count(*) AS n FROM parental_consents").fetchone()["n"] == 0


# --- Droits et champs privés ------------------------------------------------------------------


def test_droits_et_champs_prives(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, coach: dict[str, Any], fake: FakeStripe
) -> None:
    make_coach(
        client, monkeypatch, discord_id=COACH2_ID, name="Brume", slug="brume", account_index=2
    )
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 16))
    public = json.dumps(
        [
            client.get("/api/coaching/coaches").json(),
            client.get("/api/coaching/coaches/kairo").json(),
        ]
    )
    for secret in ("kairo#0001", "meet.example", VALID_SIRET, "acct_1", "user_id", "Élève"):
        assert secret not in public
    calendar = json.dumps(calendar_of(client, coach, local_start(4, 16)))
    assert "Élève" not in calendar and "student" not in calendar
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    assert client.get(f"/api/coaching/bookings/{booking_id}").status_code == 404
    assert client.post(f"/api/coaching/bookings/{booking_id}/cancel").status_code == 404
    sign_in(client, monkeypatch, COACH2_ID, "Brume")
    assert (
        client.post(f"/api/coaching/coach/bookings/{booking_id}/cancel", json={}).status_code == 404
    )
    assert client.get("/api/admin/coaching/coaches").status_code == 403
    assert client.get("/api/coaching/coach/me").json()["coach"]["slug"] == "brume"
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    assert client.get("/api/coaching/coach/me").status_code == 403


# --- Prix, commission, litiges, agenda, rappels ----------------------------------------------


def test_prix_et_commission_modifies_seances_inchangees(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 17))
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    assert (
        client.put(
            f"/api/coaching/coach/offers/{coach['offer_id']}",
            json={"title": "Analyse de replay", "duration_minutes": 60, "price_cents": 4000},
        ).status_code
        == 200
    )
    too_cheap = client.put(
        f"/api/coaching/coach/offers/{coach['offer_id']}",
        json={"title": "x", "duration_minutes": 60, "price_cents": 500},
    )
    assert too_cheap.status_code == 422 and too_cheap.json()["code"] == "price_too_low"
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    cfg = client.get("/api/admin/coaching/settings").json()
    keys = (
        "min_price_cents",
        "max_price_cents",
        "booking_horizon_days",
        "min_notice_hours",
        "refund_deadline_hours",
        "hold_minutes",
        "parent_hold_hours",
        "max_upcoming_per_student",
    )
    assert (
        client.put(
            "/api/admin/coaching/settings",
            json={**{k: cfg[k] for k in keys}, "commission_bps": 1500},
        ).status_code
        == 200
    )
    row = db_conn.execute(
        "SELECT price_cents, commission_bps, commission_cents, coach_net_cents FROM bookings"
    ).fetchone()
    assert row == {
        "price_cents": 2500,
        "commission_bps": 1000,
        "commission_cents": 250,
        "coach_net_cents": 2250,
    }
    [entry] = [
        e
        for e in client.get("/api/admin/coaching/audit").json()["items"]
        if e["action"] == "settings.update"
    ]
    assert entry["before"] == {"commission_bps": 1000} and entry["after"] == {
        "commission_bps": 1500
    }
    response = book(
        client, monkeypatch, coach, local_start(5, 10), student=STUDENT2_ID, name="Autre"
    )
    assert (
        db_conn.execute(
            "SELECT commission_cents FROM bookings WHERE id = %s", (response.json()["id"],)
        ).fetchone()["commission_cents"]
        == 600
    )


def test_litige_enregistre_et_visible(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    booking_id = confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 18))
    payment = db_conn.execute("SELECT charge_id FROM payments").fetchone()
    dispute = {
        "id": "dp_1",
        "charge": payment["charge_id"],
        "amount": 2500,
        "reason": "fraudulent",
        "status": "needs_response",
        "evidence_details": {"due_by": int(time.time()) + 86400},
    }
    assert send_event(client, "charge.dispute.created", dispute).status_code == 200
    assert db_conn.execute("SELECT status FROM payments").fetchone()["status"] == "disputed"
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    [listed] = client.get("/api/admin/coaching/disputes").json()
    assert (
        listed["stripe_dispute_id"] == "dp_1"
        and listed["booking_id"] == booking_id
        and listed["coach_name"] == "Kairo"
    )
    evidence = client.get(f"/api/admin/coaching/bookings/{booking_id}/evidence").json()
    assert evidence["cases_cochees"]["pas_de_partage_de_compte_ni_de_boost"] is True
    send_event(client, "charge.dispute.closed", {**dispute, "status": "won"})
    assert db_conn.execute("SELECT status FROM payments").fetchone()["status"] == "succeeded"


def test_agenda_verrouille_par_les_seances_confirmees(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, coach: dict[str, Any], fake: FakeStripe
) -> None:
    start = local_start(4, 19)
    confirmed_booking(client, monkeypatch, coach, fake, start)
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    day = start.astimezone(PARIS).date()
    monday = day - timedelta(days=day.weekday())
    agenda = client.get("/api/coaching/coach/availability", params={"week": day.isoformat()}).json()
    assert agenda["week"] == monday.isoformat()
    [session] = [s for s in agenda["sessions"] if s["date_local"] == day.isoformat()]
    assert session["start_local"] == 19 * 60 and session["locked"] and session["state"] == "booked"
    assert "student_id" not in session and "display_name" not in session
    # Vider la semaine fermerait la séance : refusé.
    removed = client.put(
        "/api/coaching/coach/availability/week", json={"week": monday.isoformat(), "slots": []}
    )
    assert removed.status_code == 409 and removed.json()["code"] == "confirmed_booking_conflict"
    # Garder seulement la séance, fermer le reste : accepté.
    kept = client.put(
        "/api/coaching/coach/availability/week",
        json={
            "week": monday.isoformat(),
            "slots": [
                {"date_local": day.isoformat(), "start_local": 19 * 60, "end_local": 20 * 60}
            ],
        },
    )
    assert kept.status_code == 200, kept.text
    other_day = day + timedelta(days=1) if day.weekday() < 6 else day - timedelta(days=1)
    sign_in(client, monkeypatch, STUDENT2_ID, "Autre")
    calendar = calendar_of(client, coach, datetime.combine(other_day, dtime(12), tzinfo=PARIS))
    assert not any(
        datetime.fromisoformat(s).astimezone(PARIS).date() == other_day for s in calendar["starts"]
    )


def test_copie_de_semaine_garde_les_seances_confirmees(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
) -> None:
    start = local_start(4, 19)
    confirmed_booking(client, monkeypatch, coach, fake, start)
    sign_in(client, monkeypatch, COACH_ID, "Kairo")
    day = start.astimezone(PARIS).date()
    target = day - timedelta(days=day.weekday())
    source = target + timedelta(weeks=3)
    # Semaine source : le mardi 10:00-12:00 seulement.
    tuesday = source + timedelta(days=1)
    assert (
        client.put(
            "/api/coaching/coach/availability/week",
            json={
                "week": source.isoformat(),
                "slots": [
                    {"date_local": tuesday.isoformat(), "start_local": 600, "end_local": 720}
                ],
            },
        ).status_code
        == 200
    )
    copied = client.post(
        "/api/coaching/coach/availability/copy",
        json={"from_week": source.isoformat(), "to_weeks": [target.isoformat()]},
    )
    assert copied.status_code == 200 and copied.json()["copied"] == 1, copied.text
    rows = db_conn.execute(
        "SELECT date_local, start_local, end_local FROM coach_slots "
        "WHERE coach_id = %s AND date_local >= %s AND date_local < %s ORDER BY date_local",
        (coach["id"], max(target, datetime.now(PARIS).date()), target + timedelta(days=7)),
    ).fetchall()
    ranges = {(r["date_local"], r["start_local"], r["end_local"]) for r in rows}
    # La séance confirmée reste ouverte, le reste suit la semaine copiée.
    assert (day, 19 * 60, 20 * 60) in ranges
    expected_tuesday = target + timedelta(days=1)
    if expected_tuesday >= datetime.now(PARIS).date() and expected_tuesday != day:
        assert (expected_tuesday, 600, 720) in ranges
    assert all(r[0] in (day, expected_tuesday) for r in ranges)
    # Une semaine passée ou trop de semaines : refusé.
    past = client.post(
        "/api/coaching/coach/availability/copy",
        json={
            "from_week": source.isoformat(),
            "to_weeks": [(target - timedelta(weeks=2)).isoformat()],
        },
    )
    assert past.status_code == 422
    too_many = client.post(
        "/api/coaching/coach/availability/copy",
        json={
            "from_week": source.isoformat(),
            "to_weeks": [(source + timedelta(weeks=n)).isoformat() for n in range(1, 14)],
        },
    )
    assert too_many.status_code == 422


def test_rappels_sans_doublon(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    coach: dict[str, Any],
    fake: FakeStripe,
    db_conn: psycopg.Connection,
    isolated_db_url: str,
) -> None:
    confirmed_booking(client, monkeypatch, coach, fake, local_start(4, 20))
    db_conn.execute(
        "UPDATE bookings SET starts_at = now() + interval '50 minutes', ends_at = now() + interval '110 minutes', created_at = now() - interval '3 days'"
    )
    run_tasks(isolated_db_url)
    first = db_conn.execute(
        "SELECT reminder_1h_sent_at, reminder_24h_sent_at FROM bookings"
    ).fetchone()
    assert first["reminder_1h_sent_at"] is not None and first["reminder_24h_sent_at"] is None
    run_tasks(isolated_db_url)
    assert (
        db_conn.execute("SELECT reminder_1h_sent_at FROM bookings").fetchone()[
            "reminder_1h_sent_at"
        ]
        == first["reminder_1h_sent_at"]
    )
