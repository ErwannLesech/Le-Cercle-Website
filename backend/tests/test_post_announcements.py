"""Annonce Discord d'une actualité publiée : message, échéance et une seule annonce. Aucun réseau réel."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx
import psycopg
import pytest
from psycopg.rows import dict_row

from app.core.config import settings
from app.db.init_db import init_db
from app.models.post import PostIn
from app.services import discord_bot, post_announcements, posts

POST: dict[str, Any] = {
    "id": UUID("8f14e45f-ceea-467a-9f4e-0d6a5c1a2b3c"),
    "slug": "la-finale",
    "title": "La finale",
    "excerpt": "@everyone venez voir",
    "body": "Texte",
    "category": "Compétition",
    "format": "article",
    "source": "official",
    "author": "Kaï",
    "cover_url": "/media/cover.webp",
    "video_thumbnail_url": None,
    "published_at": datetime(2026, 10, 14, 12, 0, tzinfo=UTC),
}


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "discord_ladder_bot_token": "jeton-classement",
        "discord_news_channel_id": "123456789012345678",
        "discord_news_role_ids": "111, abc,111",
        "site_url": "https://le-cercle.example",
    }.items():
        monkeypatch.setattr(settings, name, value)


def test_message_image_titre_texte_boutons_et_appel_a_liker() -> None:
    message = discord_bot.build_news_message({**POST, "body": "Un **grand** match"})
    assert message["content"] == "<@&111> 📰 **Nouvelle actualité** sur le site du Cercle"
    assert message["allowed_mentions"] == {"parse": [], "roles": ["111"]}
    embed = message["embeds"][0]
    url = "https://le-cercle.example/actualites/la-finale"
    assert embed["url"] == url
    # Catégorie juste sous le titre, puis le texte (markdown laissé à Discord, sans coupe).
    assert embed["description"] == "🏷️ **Compétition**\n\nUn **grand** match"
    assert embed["image"] == {"url": "https://le-cercle.example/media/cover.webp"}
    # Actualité de l'équipe : pas d'auteur affiché, mais toujours l'appel à liker.
    assert [f["name"] for f in embed["fields"]] == ["❤️ Un like fait plaisir"]
    assert f"({url}#like)" in embed["fields"][-1]["value"]
    [row] = message["components"]
    assert [(b["style"], b["url"]) for b in row["components"]] == [(5, url), (5, f"{url}#like")]


def test_actualite_de_la_communaute_signe_son_auteur_et_video_prend_sa_vignette() -> None:
    post = {
        **POST,
        "source": "community",
        "format": "video",
        "cover_url": None,
        "video_thumbnail_url": "https://img.example/v.jpg",
        "body": "",
    }
    embed = discord_bot.build_news_message(post)["embeds"][0]
    assert {"name": "Par", "value": "Kaï", "inline": True} in embed["fields"]
    assert embed["image"] == {"url": "https://img.example/v.jpg"}
    assert embed["description"].endswith("\n\n@everyone venez voir")  # sans texte, l'extrait


def test_sans_role_ni_image_le_message_reste_valide(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "discord_news_role_ids", "")
    message = discord_bot.build_news_message({**POST, "cover_url": None, "category": None})
    assert message["content"] == "📰 **Nouvelle actualité** sur le site du Cercle"
    assert message["allowed_mentions"] == {"parse": [], "roles": []}
    assert "image" not in message["embeds"][0]


def test_apercu_adapte_le_markdown_du_site_a_discord() -> None:
    source = (
        "## Titre\n"
        "![couverture](https://img.example/a.jpg)\n"
        "Texte avec [lien interne](/equipes) et [externe](https://x.example).\n"
        "---\n"
        "| Équipe | Score |\n"
        "|---|---:|\n"
        "| Alpha | 3 |\n"
        "- une\n- deux"
    )
    preview, truncated = discord_bot.markdown_preview(source)
    assert truncated is False
    assert preview == (
        "## Titre\n"
        "Texte avec [lien interne](https://le-cercle.example/equipes) et [externe](https://x.example).\n"
        "• Équipe · Score\n"
        "• Alpha · 3\n"
        "- une\n- deux"
    )


def test_apercu_long_coupe_en_fin_de_paragraphe_et_renvoie_vers_le_site() -> None:
    paragraphs = [f"Paragraphe {i} " + "mot " * 20 for i in range(30)]
    body = "\n\n".join(paragraphs)
    preview, truncated = discord_bot.markdown_preview(body, limit=500)
    assert truncated is True
    assert len(preview) <= 505 and preview.endswith(" …")
    assert preview.removesuffix(" …").endswith("mot")  # paragraphe entier, jamais coupé au milieu
    description = discord_bot.build_news_message({**POST, "body": body})["embeds"][0]["description"]
    assert len(description) <= 4096
    assert description.endswith(
        "**[Lire la suite sur le site →](https://le-cercle.example/actualites/la-finale)**"
    )


def test_apercu_sans_saut_de_ligne_ferme_le_gras_ouvert_par_la_coupe() -> None:
    preview, truncated = discord_bot.markdown_preview("**" + "mot " * 200 + "**", limit=100)
    assert truncated is True
    assert preview.count("**") % 2 == 0


def test_envoi_par_le_bot_du_classement_dans_le_salon_des_actualites() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        discord_bot.send_news(POST, client=client)
    assert seen[0].url.path.endswith("/channels/123456789012345678/messages")
    assert seen[0].headers["Authorization"] == "Bot jeton-classement"


@pytest.mark.parametrize(
    "missing", ["discord_ladder_bot_token", "discord_news_channel_id", "site_url"]
)
def test_non_configure_sans_jeton_salon_ou_adresse_du_site(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    assert discord_bot.is_news_configured() is True
    monkeypatch.setattr(settings, missing, "")
    assert discord_bot.is_news_configured() is False


@pytest.mark.parametrize(
    ("setting", "variable"),
    [
        ("discord_ladder_bot_token", "DISCORD_LADDER_BOT_TOKEN"),
        ("discord_news_channel_id", "DISCORD_NEWS_CHANNEL_ID"),
        ("site_url", "SITE_URL"),
    ],
)
def test_reglage_manquant_nomme_dans_les_logs(
    monkeypatch: pytest.MonkeyPatch, setting: str, variable: str
) -> None:
    assert discord_bot.missing_news_settings() == []
    monkeypatch.setattr(settings, setting, "")
    assert discord_bot.missing_news_settings() == [variable]


# --- Échéance (PostgreSQL) -----------------------------------------------------


@pytest.fixture
def conn(isolated_db_url: str) -> Iterator[psycopg.Connection]:
    init_db(isolated_db_url)
    with psycopg.connect(isolated_db_url, row_factory=dict_row) as connection:
        yield connection


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    titles: list[str] = []
    monkeypatch.setattr(discord_bot, "send_news", lambda post: titles.append(post["title"]))
    return titles


def _insert(
    conn: psycopg.Connection,
    title: str,
    *,
    published_ago: timedelta | None,
    review_status: str = "approved",
    kind: str = "news",
) -> None:
    conn.execute(
        "INSERT INTO posts (kind, slug, title, body, published_at, review_status) "
        "VALUES (%s, %s, %s, 'b', now() - %s::interval, %s)",
        (kind, title, title, published_ago, review_status),
    )
    conn.commit()


def test_annonce_apres_le_delai_seulement(conn: psycopg.Connection, sent: list[str]) -> None:
    _insert(conn, "trop-recente", published_ago=timedelta(minutes=2))
    _insert(conn, "assez-ancienne", published_ago=timedelta(minutes=4))
    _insert(conn, "brouillon", published_ago=None)
    _insert(conn, "en-attente", published_ago=timedelta(minutes=10), review_status="pending")
    _insert(conn, "evenement", published_ago=timedelta(minutes=10), kind="event")
    _insert(conn, "trop-ancienne", published_ago=timedelta(days=3))
    conn.execute(
        "INSERT INTO posts (kind, slug, title, body, published_at) "
        "VALUES ('news', 'programmee', 'programmee', 'b', now() + interval '1 hour')"
    )
    conn.commit()

    assert post_announcements.announce_due(conn) == 1
    assert sent == ["assez-ancienne"]


def test_une_seule_annonce_meme_republiee(conn: psycopg.Connection, sent: list[str]) -> None:
    _insert(conn, "test", published_ago=timedelta(minutes=5))
    assert post_announcements.announce_due(conn) == 1
    assert post_announcements.announce_due(conn) == 0
    # Remise en brouillon puis republiée : déjà annoncée, rien de plus.
    conn.execute("UPDATE posts SET published_at = NULL")
    conn.execute("UPDATE posts SET published_at = now() - interval '5 minutes'")
    conn.commit()
    assert post_announcements.announce_due(conn) == 0
    assert sent == ["test"]


def _edit(conn: psycopg.Connection, published_at: datetime | None) -> None:
    post_id = conn.execute("SELECT id FROM posts").fetchone()["id"]  # type: ignore[index]
    posts.update(conn, "news", post_id, PostIn(title="test", body="b", published_at=published_at))


def test_nouvelle_date_de_publication_relance_l_annonce(
    conn: psycopg.Connection, sent: list[str]
) -> None:
    _insert(conn, "test", published_ago=timedelta(minutes=5))
    assert post_announcements.announce_due(conn) == 1
    published = conn.execute("SELECT published_at FROM posts").fetchone()["published_at"]  # type: ignore[index]

    # Même date (à la seconde près, l'éditeur n'envoie que les minutes) : rien de nouveau.
    _edit(conn, published.replace(second=0, microsecond=0))
    assert post_announcements.announce_due(conn) == 0

    # Brouillon puis nouvelle date : due trois minutes après la nouvelle date seulement.
    _edit(conn, None)
    _edit(conn, datetime.now(UTC))
    assert post_announcements.announce_due(conn) == 0
    _edit(conn, datetime.now(UTC) - timedelta(minutes=5))
    assert post_announcements.announce_due(conn) == 1
    assert sent == ["test", "test"]


def test_echec_d_envoi_retente_au_passage_suivant(
    conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    _insert(conn, "fragile", published_ago=timedelta(minutes=5))

    def fail(post: Any) -> None:
        raise discord_bot.DiscordBotError("Discord injoignable")

    monkeypatch.setattr(discord_bot, "send_news", fail)
    assert post_announcements.announce_due(conn) == 0
    titles: list[str] = []
    monkeypatch.setattr(discord_bot, "send_news", lambda post: titles.append(post["title"]))
    assert post_announcements.announce_due(conn) == 1
    assert titles == ["fragile"]


def test_non_configure_n_envoie_rien(
    conn: psycopg.Connection, sent: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "discord_news_channel_id", "")
    _insert(conn, "silencieuse", published_ago=timedelta(minutes=5))
    assert post_announcements.announce_due(conn) == 0 and sent == []
    # Pas marquée annoncée : elle le sera si le salon est configuré plus tard.
    row = conn.execute("SELECT announced_at FROM posts").fetchone()
    assert row is not None and row["announced_at"] is None
