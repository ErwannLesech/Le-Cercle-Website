"""
Candidatures du formulaire de recrutement (table `applications`).

Le formulaire est public : ce module ne fait qu'enregistrer, la notification de
l'équipe est dans `app/services/notifications.py`.
"""

from datetime import timedelta
from typing import Any

import psycopg

from app.core.config import settings
from app.models.application import ApplicationIn


def create(conn: psycopg.Connection, data: ApplicationIn) -> dict[str, Any]:
    """Enregistre la candidature (statut « new ») et renvoie la ligne créée."""
    row = conn.execute(
        """
        INSERT INTO applications (role_sought, handle, contact, motivation, link, purge_after)
        VALUES (%(role_sought)s, %(handle)s, %(contact)s, %(motivation)s, %(link)s,
                now() + %(retention)s)
        RETURNING id, role_sought, handle, contact, motivation, link, created_at
        """,
        {
            "role_sought": data.role_sought,
            "handle": data.handle,
            "contact": data.contact,
            "motivation": data.motivation,
            "link": data.link,
            "retention": timedelta(days=settings.application_retention_days),
        },
    ).fetchone()
    conn.commit()
    assert row is not None
    return row


def purge_expired(conn: psycopg.Connection) -> int:
    """
    Supprime les candidatures dont la conservation est échue (RGPD, cf. `purge_after`).
    Les candidatures acceptées sont conservées : la durée ne vise que celles qui
    n'aboutissent pas (DAT §4.1.6).

    Appelée à chaque nouvelle candidature plutôt que par une tâche planifiée : le
    volume est très faible (quelques dizaines par an) et cela n'ajoute ni
    dépendance ni processus.
    """
    deleted = conn.execute(
        "DELETE FROM applications WHERE purge_after < now() AND status <> 'accepted' RETURNING id"
    ).fetchall()
    conn.commit()
    return len(deleted)
