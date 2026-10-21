"""
Plan du site (`/sitemap.xml`) pour les moteurs de recherche.

Le site est une application d'une seule page : sans ce fichier, Google ne découvre
une fiche d'équipe, un événement ou une actualité qu'en suivant les liens, donc
tard et mal. Les pages sont celles que le public voit : équipes visibles, événements
et actualités publiés (brouillons et programmation future exclus), jamais l'espace
d'administration, la connexion ni le compte.
"""

from datetime import date, datetime
from xml.sax.saxutils import escape

import psycopg

from app.core.config import settings

# (chemin, fréquence de mise à jour indicative, priorité) - pages sans paramètre.
STATIC_PAGES: tuple[tuple[str, str, str], ...] = (
    ("/", "daily", "1.0"),
    ("/actualites", "daily", "0.8"),
    ("/events", "daily", "0.8"),
    ("/equipes", "weekly", "0.8"),
    ("/classement", "daily", "0.7"),
    ("/createurs", "weekly", "0.6"),
    ("/partenaires", "monthly", "0.5"),
    ("/recrutement", "monthly", "0.6"),
)

Entry = tuple[str, date | None, str, str]


def _day(value: datetime | date | None) -> date | None:
    return value.date() if isinstance(value, datetime) else value


def _dynamic_entries(conn: psycopg.Connection) -> list[Entry]:
    """Fiches publiques : (chemin, dernière modification, fréquence, priorité)."""
    entries: list[Entry] = []
    # Équipes : pas de `updated_at` en base, donc pas de <lastmod> (mieux qu'une date fausse).
    teams = conn.execute(
        "SELECT slug FROM teams WHERE is_visible ORDER BY sort_order, lower(name), id"
    ).fetchall()
    entries += [(f"/equipes/{row['slug']}", None, "weekly", "0.7") for row in teams]
    events = conn.execute(
        "SELECT slug, updated_at FROM events "
        "WHERE published_at IS NOT NULL AND published_at <= now() ORDER BY starts_at DESC, id"
    ).fetchall()
    entries += [(f"/events/{r['slug']}", _day(r["updated_at"]), "weekly", "0.6") for r in events]
    posts = conn.execute(
        "SELECT slug, updated_at FROM posts WHERE kind = 'news' AND review_status = 'approved' "
        "AND published_at IS NOT NULL AND published_at <= now() ORDER BY published_at DESC, id"
    ).fetchall()
    entries += [
        (f"/actualites/{r['slug']}", _day(r["updated_at"]), "monthly", "0.6") for r in posts
    ]
    if settings.coaching_enabled:  # Lot 2 : seulement quand le module est ouvert
        entries.append(("/coaching", None, "daily", "0.7"))
        coaches = conn.execute(
            "SELECT slug, updated_at FROM coaches c WHERE status = 'active' AND EXISTS "
            "(SELECT 1 FROM coach_offers o WHERE o.coach_id = c.id AND o.is_active) "
            "ORDER BY lower(display_name), id"
        ).fetchall()
        entries += [
            (f"/coaching/{r['slug']}", _day(r["updated_at"]), "weekly", "0.6") for r in coaches
        ]
    return entries


def build_sitemap(conn: psycopg.Connection, base_url: str) -> str:
    """Le document XML complet ; `base_url` sans « / » final (cf. `Settings.public_site_url`)."""
    entries: list[Entry] = [(path, None, freq, prio) for path, freq, prio in STATIC_PAGES]
    entries += _dynamic_entries(conn)
    urls: list[str] = []
    for path, lastmod, freq, prio in entries:
        lines = [f"    <loc>{escape(base_url + path)}</loc>"]
        if lastmod is not None:
            lines.append(f"    <lastmod>{lastmod.isoformat()}</lastmod>")
        lines += [f"    <changefreq>{freq}</changefreq>", f"    <priority>{prio}</priority>"]
        urls.append("  <url>\n" + "\n".join(lines) + "\n  </url>")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
