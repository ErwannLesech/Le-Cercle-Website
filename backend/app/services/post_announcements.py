"""
Annonce Discord d'une actualité publiée.

Une actualité est annoncée une fois qu'elle est restée publiée `news_announce_delay_seconds`
(3 minutes par défaut) : on peut la publier pour tester puis la repasser en brouillon sans que
le salon ne s'en aperçoive. « Publiée » a le sens du site public : date atteinte et, pour la
communauté, validée par la modération. Une actualité programmée est donc comptée à partir de sa
date de publication, pas de sa création.

Une annonce par date de publication (`posts.announced_at`) : modifier l'actualité ne la
ré-annonce pas, mais changer sa date de publication (`posts.update`) remet l'annonce à faire.
Un échec d'envoi (Discord injoignable, salon inaccessible) est retenté au passage suivant, tant
que l'actualité reste dans la fenêtre `news_announce_max_age_seconds`.

Appelé périodiquement par `app/main.py`, dans le même processus que le reste du backend.
"""

import logging

import psycopg

from app.core.config import settings
from app.services import discord_bot
from app.services.posts import SELECT_POST

logger = logging.getLogger("uvicorn.error")

# `make_interval(secs => …)` : pas de concaténation de texte dans la requête.
DUE_WHERE = """
    p.kind = 'news' AND p.review_status = 'approved' AND p.announced_at IS NULL
    AND p.published_at <= now() - make_interval(secs => %(delay)s)
    AND p.published_at >= now() - make_interval(secs => %(max_age)s)
"""


def announce_due(conn: psycopg.Connection) -> int:
    """Annonce les actualités arrivées à échéance ; renvoie le nombre d'annonces envoyées."""
    if not discord_bot.is_news_configured():
        return 0
    due = conn.execute(
        f"{SELECT_POST} WHERE {DUE_WHERE} ORDER BY p.published_at",
        {
            "delay": settings.news_announce_delay_seconds,
            "max_age": settings.news_announce_max_age_seconds,
        },
    ).fetchall()
    sent = 0
    for post in due:
        reference = str(post["id"])[:8]
        try:
            discord_bot.send_news(post)
        except discord_bot.DiscordBotError as error:
            logger.warning("Actualité %s : annonce Discord échouée : %s", reference, error)
            continue
        conn.execute("UPDATE posts SET announced_at = now() WHERE id = %s", (post["id"],))
        conn.commit()
        logger.info("Actualité %s : annoncée sur Discord", reference)
        sent += 1
    return sent
