"""
Mise en forme des messages du bot Discord du classement (« embeds »).

Pur : reçoit des lignes de `riot_accounts` (dicts), renvoie des dicts JSON prêts
pour Discord, sans réseau ni base — donc testable tel quel. Reprend la direction
artistique du site : rouge encre en accent (`--color-accent-red`), doré / argent /
bronze pour le podium (`--color-medal-*`, cf. frontend/src/styles/theme.css).
Décision développeur du 2026-09-30, à valider avec le client.

Limites Discord respectées : 10 embeds par message, 6000 caractères au total,
4096 dans une description, 256 dans un titre.
"""

import re
from typing import Any

from app.core.config import settings
from app.models.riot import APEX_TIERS, riot_id, winrate
from app.services import riot_assets

# Couleurs de la DA (thème clair du site).
RED = 0x8C1F28
GOLD = 0xB6913F
SILVER = 0x8B8F96
BRONZE = 0xA26A41
PODIUM: tuple[tuple[str, int], ...] = (("🥇", GOLD), ("🥈", SILVER), ("🥉", BRONZE))

# Le classement s'affiche en cartes pour le podium, puis en tableau pour la suite.
PODIUM_SIZE = len(PODIUM)
NAME_WIDTH = 16
BAR_SEGMENTS = 10
MAX_EMBEDS = 10

TIER_LABELS_FR: dict[str, str] = {
    "IRON": "Fer",
    "BRONZE": "Bronze",
    "SILVER": "Argent",
    "GOLD": "Or",
    "PLATINUM": "Platine",
    "EMERALD": "Émeraude",
    "DIAMOND": "Diamant",
    "MASTER": "Maître",
    "GRANDMASTER": "Grand Maître",
    "CHALLENGER": "Challenger",
}
POSITION_LABELS_FR: dict[str, str] = {
    "top": "Top",
    "jungle": "Jungle",
    "mid": "Mid",
    "adc": "ADC",
    "support": "Support",
}

_MARKDOWN = re.compile(r"([\\*_~`|>])")
_HEX_COLOR = re.compile(r"#?([0-9a-fA-F]{6})")


def escape(text: str) -> str:
    """Neutralise le markdown d'un texte saisi par un utilisateur (pseudo, équipe)."""
    return _MARKDOWN.sub(r"\\\1", text)


def reply(*embeds: dict[str, Any]) -> dict[str, Any]:
    """Réponse du bot : des embeds, sans texte (la mise en forme fait tout le message)."""
    return {"embeds": list(embeds)}


def notice(title: str, text: str, *, ok: bool = True) -> dict[str, Any]:
    """Petit encart de confirmation (doré) ou d'erreur (rouge encre)."""
    return {
        "title": f"{'✅' if ok else '❌'} {title}",
        "description": text,
        "color": GOLD if ok else RED,
        "footer": {"text": "Le Cercle · Classement communauté"},
    }


def error_reply(text: str) -> dict[str, Any]:
    return reply(notice("Oups", text, ok=False))


# --- Briques d'affichage -------------------------------------------------------


def tier_label(account: dict[str, Any]) -> str | None:
    """« Diamant II », « Challenger » ; None si le compte n'est pas classé."""
    tier = account["tier"]
    if not tier or tier == "UNRANKED":
        return None
    label = TIER_LABELS_FR.get(tier, tier.capitalize())
    if account["division"] and tier not in APEX_TIERS:
        label += f" {account['division']}"
    return label


def rank_line(account: dict[str, Any]) -> str:
    label = tier_label(account)
    return "Non classé" if label is None else f"{label} · {account['league_points']} LP"


def lp_bar(account: dict[str, Any]) -> str | None:
    """Jauge de LP vers la promotion (0-100). Aucune pour un compte non classé ou apex (LP sans plafond)."""
    if tier_label(account) is None or account["tier"] in APEX_TIERS:
        return None
    filled = max(0, min(BAR_SEGMENTS, account["league_points"] * BAR_SEGMENTS // 100))
    return "▰" * filled + "▱" * (BAR_SEGMENTS - filled)


def display_name(account: dict[str, Any]) -> str:
    """Comme le site : le pseudo du joueur rattaché, à défaut le nom du compte."""
    return account.get("player_handle") or account["display_name"] or account["game_name"]


def _record(account: dict[str, Any]) -> str:
    return f"{account['wins']}V {account['losses']}D"


def _winrate(account: dict[str, Any]) -> str:
    rate = winrate(account["wins"], account["losses"])
    return "—" if rate is None else f"{rate:g} %"


def _streak(account: dict[str, Any]) -> str | None:
    streak = account.get("streak") or 0
    if abs(streak) < 2:
        return None
    return f"🔥 {streak} victoires" if streak > 0 else f"🧊 {-streak} défaites"


def _team_color(account: dict[str, Any]) -> int | None:
    match = _HEX_COLOR.fullmatch(str(account.get("team_color") or ""))
    return int(match.group(1), 16) if match else None


def _site_link(path: str = "") -> str | None:
    base = settings.public_site_url
    return f"{base}{path}" if base else None


# --- Cartes ---------------------------------------------------------------------


def account_card(
    account: dict[str, Any], *, place: int | None = None, color: int | None = None
) -> dict[str, Any]:
    """
    Carte d'un compte : icône d'invocateur, emblème et jauge de rang, bilan.
    `place` (1, 2, 3…) ajoute la médaille du podium dans l'en-tête.
    """
    author = rank_line(account)
    if place:
        medal = PODIUM[place - 1][0] if place <= PODIUM_SIZE else f"#{place}"
        author = f"{medal}  {author}"
    description = f"**{escape(riot_id(account['game_name'], account['tag_line']))}**"
    if bar := lp_bar(account):
        description += f"\n{bar}"
    fields = [
        {"name": "Bilan", "value": _record(account), "inline": True},
        {"name": "Winrate", "value": _winrate(account), "inline": True},
    ]
    context = [
        escape(account["team_name"]) if account.get("team_name") else None,
        POSITION_LABELS_FR.get(account.get("player_position") or ""),
    ]
    if any(context):
        fields.append(
            {"name": "Équipe", "value": " · ".join(c for c in context if c), "inline": True}
        )
    if streak := _streak(account):
        fields.append({"name": "Série", "value": streak, "inline": True})
    if account.get("is_in_game"):
        fields.append({"name": "Statut", "value": "🟢 En partie", "inline": True})

    author_block: dict[str, Any] = {"name": author}
    if emblem := riot_assets.rank_emblem_png_url(account["tier"]):
        author_block["icon_url"] = emblem
    card: dict[str, Any] = {
        "author": author_block,
        "title": escape(display_name(account)),
        "description": description,
        "color": color if color is not None else (_team_color(account) or RED),
        "fields": fields,
    }
    if icon := riot_assets.profile_icon_url(account.get("profile_icon_id")):
        card["thumbnail"] = {"url": icon}
    return card


def _table_row(place: int, account: dict[str, Any]) -> str:
    name = display_name(account).replace("`", "'")
    name = name if len(name) <= NAME_WIDTH else name[: NAME_WIDTH - 1] + "…"
    label = tier_label(account)
    rank = "—" if label is None else f"{label} {account['league_points']}LP"
    return f"{place:>2}. {name:<{NAME_WIDTH}} {rank:<18} {_winrate(account):>7}"


def ladder_embeds(accounts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Le haut du classement : trois cartes de podium (or, argent, bronze) puis un
    tableau pour les places suivantes. Le dernier embed renvoie vers la page du site.
    """
    embeds = [
        account_card(account, place=place, color=PODIUM[place - 1][1])
        for place, account in enumerate(accounts[:PODIUM_SIZE], start=1)
    ]
    rest = accounts[PODIUM_SIZE:]
    if rest:
        rows = [_table_row(place, a) for place, a in enumerate(rest, start=PODIUM_SIZE + 1)]
        embeds.append(
            {
                "title": "Le reste du classement",
                "description": "```\n" + "\n".join(rows) + "\n```",
                "color": RED,
            }
        )
    footer = "Le Cercle · Classement SoloQ"
    if url := _site_link("/classement"):
        embeds[-1].setdefault("title", "Classement complet")
        embeds[-1]["url"] = url
        footer += f" · {url.split('://', 1)[1]}"
    embeds[-1]["footer"] = {"text": footer}
    return embeds


def rank_embeds(accounts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Une carte par compte lié (plafonné au maximum d'embeds d'un message Discord)."""
    return [account_card(account) for account in accounts[:MAX_EMBEDS]]
