"""Messages du bot classement : cartes, tableau, encarts. Aucun réseau, aucune base."""

from typing import Any

import pytest

from app.core.config import settings
from app.services import discord_embeds as embeds
from app.services import discord_interactions as interactions


def account(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "game_name": "Nova",
        "tag_line": "EUW",
        "display_name": None,
        "player_handle": "Nova la Douce",
        "player_position": "support",
        "team_name": "Cercle Alpha",
        "team_color": "#8c1f28",
        "tier": "DIAMOND",
        "division": "II",
        "league_points": 54,
        "wins": 120,
        "losses": 98,
        "streak": 3,
        "is_in_game": False,
        "profile_icon_id": 4568,
    }
    return {**base, **overrides}


def test_carte_de_podium_complete() -> None:
    card = embeds.account_card(account(), place=1, color=embeds.GOLD)
    assert card["title"] == "Nova la Douce"  # le joueur d'abord, comme sur le site
    assert card["color"] == embeds.GOLD
    assert card["author"]["name"] == "🥇  Diamant II · 54 LP"
    assert card["author"]["icon_url"].endswith("/diamond.png")  # PNG : Discord ne lit pas le SVG
    assert card["thumbnail"]["url"].endswith("/profileicon/4568.png")
    assert "Nova#EUW" in card["description"] and "▰▰▰▰▰▱▱▱▱▱" in card["description"]
    fields = {f["name"]: f["value"] for f in card["fields"]}
    assert fields["Bilan"] == "120V 98D" and fields["Winrate"] == "55 %"
    assert fields["Équipe"] == "Cercle Alpha · Support"
    assert fields["Série"] == "🔥 3 victoires"


def test_compte_non_classe_sans_emblem_ni_jauge() -> None:
    card = embeds.account_card(
        account(tier="UNRANKED", division=None, league_points=0, wins=0, losses=0, streak=0)
    )
    assert card["author"]["name"] == "Non classé" and "icon_url" not in card["author"]
    assert "▰" not in card["description"] and "▱" not in card["description"]
    assert {f["name"]: f["value"] for f in card["fields"]}["Winrate"] == "—"


def test_palier_apex_sans_division_ni_jauge() -> None:
    card = embeds.account_card(account(tier="CHALLENGER", division="I", league_points=812))
    assert card["author"]["name"] == "Challenger · 812 LP"
    assert "▰" not in card["description"]


def test_couleur_d_equipe_par_defaut_rouge_encre() -> None:
    assert embeds.account_card(account(team_color="#123456"))["color"] == 0x123456
    assert embeds.account_card(account(team_color=None))["color"] == embeds.RED
    assert embeds.account_card(account(team_color="pas-une-couleur"))["color"] == embeds.RED


def test_pseudo_sans_markdown_ni_mention_active() -> None:
    card = embeds.account_card(account(player_handle="**gras** _it_ ~~x~~"))
    assert card["title"] == "\\*\\*gras\\*\\* \\_it\\_ \\~\\~x\\~\\~"


def test_classement_podium_puis_tableau() -> None:
    ladder = [account(player_handle=f"Joueur{i}", league_points=90 - i) for i in range(1, 8)]
    result = embeds.ladder_embeds(ladder)
    assert len(result) == 4  # 3 cartes + 1 tableau
    assert [e["color"] for e in result[:3]] == [embeds.GOLD, embeds.SILVER, embeds.BRONZE]
    table = result[3]["description"]
    assert table.startswith("```") and table.endswith("```")
    assert " 4. Joueur4" in table and " 7. Joueur7" in table and "Joueur3" not in table
    assert len(table.splitlines()) == 4 + 2  # 4 places + les deux lignes de clôture du bloc


def test_classement_de_moins_de_quatre_comptes_sans_tableau() -> None:
    result = embeds.ladder_embeds([account(), account(player_handle="B")])
    assert len(result) == 2 and all("author" in e for e in result)


def test_tableau_tronque_les_longs_pseudos_et_neutralise_les_backticks() -> None:
    ladder = [account()] * 3 + [account(player_handle="X`" + "y" * 40)]
    table = embeds.ladder_embeds(ladder)[3]["description"]
    assert "…" in table and table.count("`") == 6  # seuls les 2×3 backticks du bloc


def test_lien_vers_le_site_seulement_si_configure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "site_url", "")
    last = embeds.ladder_embeds([account()])[-1]
    assert "url" not in last and last["footer"]["text"] == "Le Cercle · Classement SoloQ"
    monkeypatch.setattr(settings, "site_url", "https://lecercle.example/")
    last = embeds.ladder_embeds([account()])[-1]
    assert last["url"] == "https://lecercle.example/classement"
    assert last["footer"]["text"].endswith("lecercle.example/classement")


def test_rang_une_carte_par_compte_plafonnee_a_dix() -> None:
    assert len(embeds.rank_embeds([account()] * 3)) == 3
    assert len(embeds.rank_embeds([account()] * 15)) == embeds.MAX_EMBEDS


def test_encarts_de_confirmation_et_d_erreur() -> None:
    ok, ko = embeds.notice("Fait", "texte"), embeds.error_reply("raté")["embeds"][0]
    assert ok["color"] == embeds.GOLD and ok["title"].startswith("✅")
    assert (
        ko["color"] == embeds.RED and ko["title"].startswith("❌") and ko["description"] == "raté"
    )


def test_un_message_reste_dans_les_limites_de_discord() -> None:
    ladder = [account(player_handle="é" * 60) for _ in range(25)]
    result = embeds.ladder_embeds(ladder)
    total = sum(len(str(e.get("title", ""))) + len(str(e.get("description", ""))) for e in result)
    assert len(result) <= embeds.MAX_EMBEDS and total < 6000
    assert all(len(e.get("description", "")) <= 4096 for e in result)


def test_reponse_discord_sans_mention_possible() -> None:
    response = interactions.message_response(embeds=[embeds.notice("a", "b")], ephemeral=False)
    assert response["data"]["allowed_mentions"] == {"parse": []}
    assert response["data"]["flags"] == 0 and response["data"]["embeds"][0]["title"] == "✅ a"
    deferred = interactions.message_response(
        response_type=interactions.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE
    )
    assert deferred["data"] == {"flags": interactions.EPHEMERAL}
