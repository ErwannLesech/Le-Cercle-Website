"""
Likes des actualités et actualités de la communauté (PostgreSQL requis,
cf. TEST_DATABASE_URL). Seul Discord est simulé ; le reste passe par la vraie base.
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services import notifications

from .conftest import ADMIN_ID, MEMBER_ID, requires_postgres, sign_in

pytestmark = requires_postgres

AUTHOR_ID = "333333333333333333"
READER_ID = "444444444444444444"


def _past() -> str:
    return (datetime.now(UTC) - timedelta(hours=1)).isoformat()


def _official(client: TestClient, **overrides: object) -> dict[str, Any]:
    """Une actualité officielle publiée, créée par l'administrateur déjà connecté sur `client`."""
    payload = {"title": "Saison 1", "body": "Bienvenue.", "published_at": _past(), **overrides}
    response = client.post("/api/admin/posts", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def admin(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    sign_in(client, monkeypatch, ADMIN_ID, "Aton")
    return client


@pytest.fixture
def visitor_for(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> Callable[[str, str], TestClient]:
    """Un second navigateur (sa propre session) connecté à ce compte."""

    def make(discord_id: str, name: str) -> TestClient:
        other = TestClient(app, follow_redirects=False)
        sign_in(other, monkeypatch, discord_id, name)
        return other

    return make


def certify(db_conn: psycopg.Connection, discord_id: str, *, approved: bool = True) -> None:
    # La fiche existe depuis l'inscription ; sinon (Discord jamais connecté) on la crée.
    updated = db_conn.execute(
        "UPDATE players SET is_approved = %s WHERE discord_id = %s", (approved, discord_id)
    )
    if updated.rowcount == 0:
        db_conn.execute(
            "INSERT INTO players (handle, discord_id, is_approved) VALUES (%s, %s, %s)",
            (f"joueur-{discord_id[:3]}", discord_id, approved),
        )


def draft(**overrides: object) -> dict[str, object]:
    return {"title": "Mon récit de la finale", "body": "On y était.", **overrides}


# --- Likes -------------------------------------------------------------------


def test_une_actualite_sans_like_n_en_a_aucun(admin: TestClient) -> None:
    post = _official(admin)
    assert (post["like_count"], post["source"]) == (0, "official")
    assert admin.get(f"/api/posts/{post['slug']}/like").json() == {
        "count": 0,
        "liked": False,
        "can_like": False,  # l'auteur n'aime pas sa propre actualité
    }


def test_aimer_exige_un_compte_connecte(admin: TestClient, client: TestClient) -> None:
    post = _official(admin)
    anonymous = TestClient(app, follow_redirects=False)
    assert anonymous.put(f"/api/posts/{post['slug']}/like").status_code == 401
    likes = anonymous.get(f"/api/posts/{post['slug']}/like").json()
    assert (likes["count"], likes["can_like"]) == (
        0,
        True,
    )  # un visiteur est invité à se connecter


def test_on_aime_deux_fois_pour_une_et_on_retire_son_like(
    admin: TestClient, visitor_for: Callable[[str, str], TestClient]
) -> None:
    post = _official(admin)
    slug = post["slug"]
    reader, other = visitor_for(MEMBER_ID, "Nova"), visitor_for(READER_ID, "Lux")

    assert reader.put(f"/api/posts/{slug}/like").json() == {
        "count": 1,
        "liked": True,
        "can_like": True,
    }
    # Aimer de nouveau ne double pas le like : un seul par compte.
    assert reader.put(f"/api/posts/{slug}/like").json()["count"] == 1
    after_second = other.put(f"/api/posts/{slug}/like").json()
    assert (after_second["count"], after_second["liked"]) == (2, True)

    # Les listes et la fiche portent le nombre de likes.
    assert reader.get("/api/posts").json()["items"][0]["like_count"] == 2
    assert reader.get(f"/api/posts/{slug}").json()["like_count"] == 2

    removed = reader.delete(f"/api/posts/{slug}/like").json()
    assert (removed["count"], removed["liked"]) == (1, False)
    # Retirer un like absent est sans effet.
    assert reader.delete(f"/api/posts/{slug}/like").json()["count"] == 1


def test_la_liste_indique_les_likes_du_lecteur(
    admin: TestClient, visitor_for: Callable[[str, str], TestClient]
) -> None:
    aimee = _official(admin, title="Aimée")
    autre = _official(admin, title="Pas aimée")
    reader = visitor_for(MEMBER_ID, "Nova")
    reader.put(f"/api/posts/{aimee['slug']}/like")
    visitor_for(READER_ID, "Lux").put(f"/api/posts/{autre['slug']}/like")

    mine = {p["title"]: p["liked_by_me"] for p in reader.get("/api/posts").json()["items"]}
    assert mine == {"Aimée": True, "Pas aimée": False}
    # Le nombre reste visible pour tous, aimé ou non ; un visiteur n'a aucun cœur plein.
    anonymous = TestClient(app, follow_redirects=False)
    items = anonymous.get("/api/posts").json()["items"]
    assert [(p["like_count"], p["liked_by_me"]) for p in items] == [(1, False), (1, False)]


def test_un_like_est_un_cinq_sur_cinq_en_base(
    admin: TestClient,
    visitor_for: Callable[[str, str], TestClient],
    db_conn: psycopg.Connection,
) -> None:
    """La table des notes d'origine sert de support : on peut revenir aux étoiles un jour."""
    post = _official(admin)
    visitor_for(MEMBER_ID, "Nova").put(f"/api/posts/{post['slug']}/like")
    rows = db_conn.execute(
        "SELECT score FROM post_ratings WHERE post_id = %s", (post["id"],)
    ).fetchall()
    assert [row["score"] for row in rows] == [5]


def test_les_anciennes_notes_de_4_et_5_comptent_comme_des_likes(
    admin: TestClient,
    visitor_for: Callable[[str, str], TestClient],
    db_conn: psycopg.Connection,
) -> None:
    post = _official(admin)
    slug = post["slug"]
    reader = visitor_for(MEMBER_ID, "Nova")
    other = visitor_for(READER_ID, "Lux")
    user_ids = {
        row["discord_id"]: row["id"]
        for row in db_conn.execute("SELECT id, discord_id FROM users").fetchall()
    }
    for discord_id, score in ((MEMBER_ID, 4), (READER_ID, 3)):
        db_conn.execute(
            "INSERT INTO post_ratings (post_id, user_id, score) VALUES (%s, %s, %s)",
            (post["id"], user_ids[discord_id], score),
        )
    assert reader.get(f"/api/posts/{slug}/like").json()["liked"] is True
    assert other.get(f"/api/posts/{slug}/like").json()["liked"] is False
    assert reader.get(f"/api/posts/{slug}").json()["like_count"] == 1
    # Aimer remplace une ancienne note faible par un 5 sur 5.
    assert other.put(f"/api/posts/{slug}/like").json()["count"] == 2


def test_l_auteur_n_aime_pas_sa_propre_actualite(admin: TestClient) -> None:
    post = _official(admin)
    assert admin.put(f"/api/posts/{post['slug']}/like").status_code == 403


def test_on_n_aime_pas_une_actualite_non_publiee(
    admin: TestClient, visitor_for: Callable[[str, str], TestClient]
) -> None:
    brouillon = _official(admin, title="Brouillon", published_at=None)
    reader = visitor_for(MEMBER_ID, "Nova")
    assert reader.put(f"/api/posts/{brouillon['slug']}/like").status_code == 404
    assert reader.get(f"/api/posts/{brouillon['slug']}/like").status_code == 404


def test_plafond_de_likes_par_compte(
    admin: TestClient,
    visitor_for: Callable[[str, str], TestClient],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.api import posts as posts_api

    posts_api._like_limiter.reset()
    monkeypatch.setattr(settings, "like_max_per_user_per_hour", 2)
    post = _official(admin)
    reader = visitor_for(MEMBER_ID, "Nova")
    url = f"/api/posts/{post['slug']}/like"
    assert reader.put(url).status_code == 200
    assert reader.delete(url).status_code == 200
    assert reader.put(url).status_code == 429
    posts_api._like_limiter.reset()


def test_tri_plus_aimees(admin: TestClient, db_conn: psycopg.Connection) -> None:
    """Les plus aimées d'abord ; à égalité, la plus récente."""
    peu = _official(admin, title="Peu aimée")
    beaucoup = _official(admin, title="Très aimée")
    aucune = _official(admin, title="Boudée")
    db_conn.execute(
        "INSERT INTO users (discord_id, display_name, terms_accepted_at, terms_version) "
        "SELECT 'v' || g, 'V' || g, now(), 'test' FROM generate_series(1, 5) g"
    )

    def like(post: dict[str, Any], voters: int) -> None:
        db_conn.execute(
            "INSERT INTO post_ratings (post_id, user_id, score) "
            "SELECT %s, id, 5 FROM (SELECT id FROM users WHERE discord_id LIKE 'v%%' "
            "ORDER BY discord_id LIMIT %s) v",
            (post["id"], voters),
        )

    like(peu, 1)
    like(beaucoup, 5)
    ordre_brut = [p["title"] for p in admin.get("/api/posts?sort=recent").json()["items"]]
    assert ordre_brut[0] == "Boudée"  # le plus récent d'abord : la création la plus tardive

    top = [p["title"] for p in admin.get("/api/posts?sort=top").json()["items"]]
    assert top[:3] == ["Très aimée", "Peu aimée", aucune["title"]]


def test_supprimer_le_compte_efface_ses_likes(
    admin: TestClient,
    visitor_for: Callable[[str, str], TestClient],
    db_conn: psycopg.Connection,
) -> None:
    post = _official(admin)
    reader = visitor_for(MEMBER_ID, "Nova")
    reader.put(f"/api/posts/{post['slug']}/like")
    db_conn.execute("DELETE FROM users WHERE discord_id = %s", (MEMBER_ID,))
    assert admin.get(f"/api/posts/{post['slug']}").json()["like_count"] == 0


# --- Droit d'écrire -----------------------------------------------------------


def test_seule_une_fiche_certifiee_peut_ecrire(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> None:
    assert client.get("/api/community/posts").status_code == 401
    sign_in(client, monkeypatch, AUTHOR_ID, "Kaï")
    assert client.get("/api/auth/me").json()["user"]["can_contribute"] is False
    assert client.get("/api/community/posts").status_code == 403
    assert client.post("/api/community/posts", json=draft()).status_code == 403

    certify(db_conn, AUTHOR_ID, approved=False)  # fiche non certifiée : toujours refusé
    assert client.get("/api/community/posts").status_code == 403

    db_conn.execute("UPDATE players SET is_approved = true WHERE discord_id = %s", (AUTHOR_ID,))
    # Sans reconnexion : le droit est relu à chaque requête.
    assert client.get("/api/auth/me").json()["user"]["can_contribute"] is True
    assert client.get("/api/community/posts").json() == []


# --- Cycle de vie d'une actualité de la communauté -------------------------------


@pytest.fixture
def author(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection
) -> TestClient:
    sign_in(client, monkeypatch, AUTHOR_ID, "Kaï")
    certify(db_conn, AUTHOR_ID)
    return client


@pytest.fixture
def moderator(monkeypatch: pytest.MonkeyPatch, author: TestClient) -> TestClient:
    other = TestClient(app, follow_redirects=False)
    sign_in(other, monkeypatch, ADMIN_ID, "Aton")
    return other


@pytest.fixture
def notified(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    sent: list[str] = []
    monkeypatch.setattr(
        notifications, "notify_post_for_review", lambda post: sent.append(post["title"])
    )
    return sent


def test_un_brouillon_reste_prive(
    author: TestClient, moderator: TestClient, notified: list[str]
) -> None:
    created = author.post("/api/community/posts", json=draft()).json()
    assert (created["review_status"], created["source"], created["published_at"]) == (
        "draft",
        "community",
        None,
    )
    assert moderator.get("/api/admin/posts").json() == []
    assert moderator.get(f"/api/admin/posts/{created['id']}").status_code == 404
    assert moderator.put(f"/api/admin/posts/{created['id']}", json=draft()).status_code == 404
    assert moderator.delete(f"/api/admin/posts/{created['id']}").status_code == 404
    assert author.get("/api/posts").json()["total"] == 0
    assert notified == []


def test_contenu_de_l_auteur_ignore_la_date_et_l_adresse(author: TestClient) -> None:
    created = author.post(
        "/api/community/posts", json=draft(published_at=_past(), slug="je-choisis", submit=True)
    ).json()
    assert created["published_at"] is None  # la publication relève de la modération
    assert created["slug"] == "mon-recit-de-la-finale"


def test_soumettre_previent_la_moderation_et_masque_au_public(
    author: TestClient, moderator: TestClient, notified: list[str]
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    assert created["review_status"] == "pending" and created["submitted_at"] is not None
    assert notified == ["Mon récit de la finale"]

    pending = moderator.get("/api/admin/posts?status=pending").json()
    assert [p["id"] for p in pending] == [created["id"]]
    assert author.get("/api/posts").json()["total"] == 0  # pas encore publiée
    assert author.get(f"/api/posts/{created['slug']}").status_code == 404

    # Retoucher une actualité déjà à confirmer ne re-notifie pas l'équipe.
    author.put(f"/api/community/posts/{created['id']}", json=draft(body="Plus long.", submit=True))
    assert notified == ["Mon récit de la finale"]


def test_une_actualite_a_confirmer_peut_revenir_en_brouillon(
    author: TestClient, moderator: TestClient
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    back = author.put(f"/api/community/posts/{created['id']}", json=draft(submit=False)).json()
    assert back["review_status"] == "draft"
    assert moderator.get("/api/admin/posts").json() == []


def test_valider_publie_avec_la_mention_communaute(
    author: TestClient, moderator: TestClient
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    approved = moderator.post(f"/api/admin/posts/{created['id']}/approve")
    assert approved.status_code == 200
    assert (approved.json()["review_status"], approved.json()["source"]) == (
        "approved",
        "community",
    )

    public = author.get(f"/api/posts/{created['slug']}").json()
    assert (public["author"], public["source"]) == ("Kaï", "community")
    assert author.get("/api/posts?source=community").json()["total"] == 1
    assert author.get("/api/posts?source=official").json()["total"] == 0
    assert author.get("/api/posts?source=all").json()["total"] == 1
    # Déjà traitée : on ne la valide pas deux fois.
    assert moderator.post(f"/api/admin/posts/{created['id']}/approve").status_code == 409


def test_le_filtre_de_source_separe_officiel_et_communaute(
    author: TestClient, moderator: TestClient
) -> None:
    _official(moderator, title="Annonce officielle")
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    moderator.post(f"/api/admin/posts/{created['id']}/approve")

    def titles(source: str) -> list[str]:
        return [p["title"] for p in author.get(f"/api/posts?source={source}").json()["items"]]

    assert titles("official") == ["Annonce officielle"]
    assert titles("community") == ["Mon récit de la finale"]
    assert sorted(titles("all")) == ["Annonce officielle", "Mon récit de la finale"]


def test_refus_avec_motif_puis_nouvel_envoi(
    author: TestClient, moderator: TestClient, notified: list[str]
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    rejected = moderator.post(
        f"/api/admin/posts/{created['id']}/reject", json={"note": "Reformule le titre."}
    )
    assert rejected.status_code == 200
    mine = author.get(f"/api/community/posts/{created['id']}").json()
    assert (mine["review_status"], mine["review_note"]) == ("rejected", "Reformule le titre.")
    assert author.get("/api/posts").json()["total"] == 0

    # Enregistrer sans renvoyer garde le refus (et son motif) sous les yeux de l'auteur.
    kept = author.put(f"/api/community/posts/{created['id']}", json=draft(title="Autre titre"))
    assert (kept.json()["review_status"], kept.json()["review_note"]) == (
        "rejected",
        "Reformule le titre.",
    )
    resent = author.put(
        f"/api/community/posts/{created['id']}", json=draft(title="Autre titre", submit=True)
    ).json()
    assert (resent["review_status"], resent["review_note"]) == ("pending", None)
    assert notified == ["Mon récit de la finale", "Autre titre"]


def test_modifier_une_actualite_publiee_la_remet_a_confirmer(
    author: TestClient, moderator: TestClient, notified: list[str]
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    first = moderator.post(f"/api/admin/posts/{created['id']}/approve").json()

    edited = author.put(f"/api/community/posts/{created['id']}", json=draft(body="Corrigé."))
    assert edited.json()["review_status"] == "pending"
    assert (
        author.get(f"/api/posts/{created['slug']}").status_code == 404
    )  # retirée le temps de la relecture
    assert notified[-1] == "Mon récit de la finale" and len(notified) == 2

    again = moderator.post(f"/api/admin/posts/{created['id']}/approve").json()
    assert again["published_at"] == first["published_at"]  # elle garde sa date d'origine
    assert author.get(f"/api/posts/{created['slug']}").json()["body"] == "Corrigé."


def test_un_membre_sans_droit_de_moderation_ne_valide_pas(
    author: TestClient, visitor_for: Callable[[str, str], TestClient]
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    reader = visitor_for(MEMBER_ID, "Nova")
    assert reader.post(f"/api/admin/posts/{created['id']}/approve").status_code == 403
    assert reader.post(f"/api/admin/posts/{created['id']}/reject", json={}).status_code == 403
    # Et l'auteur lui-même (pas d'administration) ne s'auto-valide pas.
    assert author.post(f"/api/admin/posts/{created['id']}/approve").status_code == 403


def test_chacun_ne_voit_que_ses_actualites(
    author: TestClient,
    visitor_for: Callable[[str, str], TestClient],
    db_conn: psycopg.Connection,
) -> None:
    created = author.post("/api/community/posts", json=draft()).json()
    certify(db_conn, READER_ID)
    other = visitor_for(READER_ID, "Lux")
    assert other.get("/api/community/posts").json() == []
    assert other.get(f"/api/community/posts/{created['id']}").status_code == 404
    assert other.put(f"/api/community/posts/{created['id']}", json=draft()).status_code == 404
    assert other.delete(f"/api/community/posts/{created['id']}").status_code == 404
    assert author.delete(f"/api/community/posts/{created['id']}").status_code == 204
    assert author.get("/api/community/posts").json() == []


def test_plafond_d_actualites_en_attente(
    author: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "community_max_pending_per_author", 1)
    first = author.post("/api/community/posts", json=draft(submit=True))
    assert first.status_code == 201
    assert (
        author.post("/api/community/posts", json=draft(title="Deux", submit=True)).status_code
        == 409
    )
    # Un brouillon reste possible, mais son envoi est refusé tant que la file est pleine.
    brouillon = author.post("/api/community/posts", json=draft(title="Trois")).json()
    refused = author.put(
        f"/api/community/posts/{brouillon['id']}", json=draft(title="Trois", submit=True)
    )
    assert refused.status_code == 409


def test_une_video_exige_son_lien(author: TestClient) -> None:
    response = author.post("/api/community/posts", json={"title": "Clip", "format": "video"})
    assert response.status_code == 422


def test_l_auteur_n_aime_pas_son_actualite_de_la_communaute(
    author: TestClient, moderator: TestClient
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    moderator.post(f"/api/admin/posts/{created['id']}/approve")
    assert author.put(f"/api/posts/{created['slug']}/like").status_code == 403
    # Le modérateur, lui, est un lecteur comme un autre.
    assert moderator.put(f"/api/posts/{created['slug']}/like").status_code == 200


def test_moderation_journalisee(
    author: TestClient, moderator: TestClient, db_conn: psycopg.Connection
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    moderator.post(f"/api/admin/posts/{created['id']}/reject", json={"note": "Non."})
    row = db_conn.execute(
        "SELECT action, entity_type, entity_label, changes FROM audit_logs WHERE action = 'reject'"
    ).fetchone()
    assert (row["action"], row["entity_type"], row["entity_label"]) == (
        "reject",
        "post",
        "Mon récit de la finale",
    )
    assert row["changes"]["review_note"]["apres"] == "Non."


def test_import_d_image_reserve_aux_contributeurs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = {"file": ("a.png", b"x", "image/png")}
    assert client.post("/api/community/media", files=files).status_code == 401
    sign_in(client, monkeypatch, MEMBER_ID, "Nova")
    assert client.post("/api/community/media", files=files).status_code == 403


def test_sitemap_ne_liste_que_les_actualites_validees(
    author: TestClient, moderator: TestClient
) -> None:
    created = author.post("/api/community/posts", json=draft(submit=True)).json()
    assert f"/actualites/{created['slug']}" not in moderator.get("/sitemap.xml").text
    moderator.post(f"/api/admin/posts/{created['id']}/approve")
    assert f"/actualites/{created['slug']}" in moderator.get("/sitemap.xml").text
