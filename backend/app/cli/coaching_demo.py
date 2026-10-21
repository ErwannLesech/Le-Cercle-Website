"""
Coachs de démonstration, pour voir le coaching en local sans rien saisir.

    docker compose exec backend python -m app.cli.coaching_demo          # crée (ou remet à neuf)
    docker compose exec backend python -m app.cli.coaching_demo --remove  # retire tout

Crée trois comptes factices (identifiants Discord 9000000000000000xx, qui ne correspondent à aucune
vraie personne), leur profil de coach ACTIF, leurs offres gratuites, leurs disponibilités et quelques
références. À réserver à une base de développement : ne jamais lancer sur la production.
"""

import argparse
import logging
import sys
from datetime import time
from typing import Any

import psycopg

from app.core.config import settings
from app.db.session import connect

logger = logging.getLogger("coaching-demo")

DEMO_ID_PREFIX = "90000000000000"  # + deux chiffres : 9000000000000001 et suivants

DEMO_COACHES: list[dict[str, Any]] = [
    {
        "discord_id": "9000000000000001",
        "name": "Mayu",
        "slug": "demo-mayu",
        "headline": "Macro, vision et décisions de jungle",
        "headline_en": "Macro, vision and jungle decision-making",
        "bio": (
            "Ancienne joueuse de division 2, je travaille avec toi sur ce qui te fait perdre des parties : "
            "les décisions de macro, la gestion des objectifs et la vision.\n\n"
            "Chaque séance part de tes propres parties : envoie-moi une VOD ou on analyse en direct."
        ),
        "roles": ["jungle", "mid"],
        "languages": ["fr", "en"],
        "specialties": ["macro", "vision", "jungle"],
        "member": True,
        "auto_confirm": True,
        "rules": [(1, "18:00", "22:00"), (3, "18:00", "22:00"), (5, "10:00", "17:00")],
        "offers": [
            (
                "Revue de VOD",
                60,
                1,
                7,
                "On regarde une de tes parties ensemble et on corrige point par point.",
            ),
            (
                "Séance live",
                90,
                1,
                7,
                "On joue, on débriefe en direct, on fixe des objectifs pour la semaine.",
            ),
        ],
        "references": [
            ("achievement", "Top 4 de la LFL2", "Équipe Exemple", "Top 4", 2025, True),
            ("team_coached", "Coach de l'académie", "Le Cercle Academy", None, 2026, True),
            ("experience", "Analyste vidéo", None, None, 2024, False),
        ],
    },
    {
        "discord_id": "9000000000000002",
        "name": "Kaito",
        "slug": "demo-kaito",
        "headline": "Du laning à la fin de partie en toplane",
        "headline_en": None,
        "bio": "Spécialiste toplane : placement, gestion de la vague et téléportations.",
        "roles": ["top", "support"],
        "languages": ["fr"],
        "specialties": ["laning", "toplane"],
        "member": False,
        "auto_confirm": False,
        "rules": [(0, "19:00", "23:00"), (2, "19:00", "23:00"), (6, "14:00", "20:00")],
        "offers": [
            (
                "Séance découverte",
                45,
                1,
                7,
                "Un premier échange pour cerner ton niveau et tes objectifs.",
            ),
            ("Pack progression", 60, 4, 7, "Quatre séances hebdomadaires, réservées d'un coup."),
        ],
        "references": [("experience", "Coach indépendant depuis 2023", None, None, 2023, False)],
    },
    {
        "discord_id": "9000000000000003",
        "name": "Sora",
        "slug": "demo-sora",
        "headline": "Bot lane : duo et trades",
        "headline_en": "Bot lane: duo play and trades",
        "bio": "Je t'aide à jouer ta lane en duo et à gagner tes trades.",
        "roles": ["adc", "support"],
        "languages": ["fr", "en"],
        "specialties": ["duo", "trades"],
        "member": True,
        "auto_confirm": True,
        "rules": [(4, "17:00", "22:00"), (5, "09:00", "13:00")],
        "offers": [
            (
                "Analyse de duo",
                60,
                1,
                7,
                "Venez à deux : on travaille la communication et les trades.",
            )
        ],
        "references": [],
    },
]


def _clock(value: str) -> time:
    return time.fromisoformat(value)


def remove(conn: psycopg.Connection) -> None:
    ids = f"{DEMO_ID_PREFIX}%"
    # `bookings.coach_id` est en RESTRICT : les séances de démonstration partent d'abord.
    conn.execute(
        "DELETE FROM bookings WHERE coach_id IN (SELECT c.id FROM coaches c "
        "JOIN users u ON u.id = c.user_id WHERE u.discord_id LIKE %s)",
        (ids,),
    )
    conn.execute("DELETE FROM users WHERE discord_id LIKE %s", (ids,))  # cascade : coach et offres
    conn.commit()


def create(conn: psycopg.Connection) -> None:
    remove(conn)
    for spec in DEMO_COACHES:
        user = conn.execute(
            """
            INSERT INTO users (discord_id, display_name, terms_accepted_at, terms_version)
            VALUES (%s, %s, now(), %s) RETURNING id
            """,
            (spec["discord_id"], spec["name"], settings.terms_version),
        ).fetchone()
        assert user is not None
        coach = conn.execute(
            """
            INSERT INTO coaches (user_id, slug, display_name, headline, headline_en, bio, roles,
                                 languages, specialties, status, is_cercle_member, auto_confirm,
                                 siret, legal_name)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'active', %s, %s, '12345678900012',
                    'Démonstration')
            RETURNING id
            """,
            (
                user["id"], spec["slug"], spec["name"], spec["headline"], spec["headline_en"],
                spec["bio"], spec["roles"], spec["languages"], spec["specialties"], spec["member"],
                spec["auto_confirm"],
            ),
        ).fetchone()  # fmt: skip
        assert coach is not None
        for weekday, start, end in spec["rules"]:
            conn.execute(
                "INSERT INTO coach_availability_rules (coach_id, weekday, start_time, end_time) "
                "VALUES (%s, %s, %s, %s)",
                (coach["id"], weekday, _clock(start), _clock(end)),
            )
        for position, (title, minutes, series, interval, description) in enumerate(spec["offers"]):
            conn.execute(
                """
                INSERT INTO coach_offers (coach_id, title, description, duration_minutes,
                                          series_size, series_interval_days, sort_order)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (coach["id"], title, description, minutes, series, interval, position),
            )
        for position, (kind, title, organisation, placement, year, verified) in enumerate(
            spec["references"]
        ):
            conn.execute(
                """
                INSERT INTO coach_references (coach_id, kind, title, organisation, placement, year,
                                              sort_order, verified_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, CASE WHEN %s THEN now() END)
                """,
                (coach["id"], kind, title, organisation, placement, year, position, verified),
            )
    conn.commit()
    logger.info("%d coachs de démonstration créés : /coaching", len(DEMO_COACHES))


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    parser = argparse.ArgumentParser(description="Coachs de démonstration (développement).")
    parser.add_argument("--remove", action="store_true", help="retirer les coachs de démonstration")
    args = parser.parse_args(argv)
    with connect() as conn:
        if args.remove:
            remove(conn)
            logger.info("Coachs de démonstration retirés.")
        else:
            create(conn)
    return 0


if __name__ == "__main__":
    sys.exit(main())
