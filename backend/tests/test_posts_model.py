import pytest
from pydantic import ValidationError

from app.models.post import PostIn
from app.services.posts import SLUG_MAX_LENGTH, candidate_slug, slugify


def test_slugify_retire_accents_ponctuation_et_espaces() -> None:
    assert slugify("Le Cercle ouvre sa saison 2026 !") == "le-cercle-ouvre-sa-saison-2026"
    assert slugify("  Ça y est : « Été »  ") == "ca-y-est-ete"


def test_slugify_titre_sans_caractere_exploitable() -> None:
    assert slugify("円 ！！") == "post"


def test_slugify_respecte_la_longueur_maximale() -> None:
    assert len(slugify("a" * 500)) == SLUG_MAX_LENGTH


def test_suffixe_numerique_respecte_la_longueur_maximale() -> None:
    base = slugify("a" * 500)
    assert candidate_slug(base, 1) == base
    candidate = candidate_slug(base, 12)
    assert candidate.endswith("-12") and len(candidate) <= SLUG_MAX_LENGTH


def test_article_valide_est_nettoye() -> None:
    post = PostIn(title="  Titre  ", body="  Texte  ", excerpt="   ", category=" Communauté ")
    assert (post.title, post.body, post.excerpt, post.category) == (
        "Titre",
        "Texte",
        None,
        "Communauté",
    )
    assert post.format == "article" and post.published_at is None


def test_article_sans_contenu_est_refuse() -> None:
    with pytest.raises(ValidationError, match="contenu"):
        PostIn(title="Titre", body="   ")


def test_titre_vide_est_refuse() -> None:
    with pytest.raises(ValidationError):
        PostIn(title="   ", body="Texte")


def test_video_exige_un_lien_mais_pas_de_texte() -> None:
    with pytest.raises(ValidationError, match="lien vidéo"):
        PostIn(title="Titre", format="video", body="Texte")
    post = PostIn(title="Titre", format="video", video_url="https://youtu.be/dQw4w9WgXcQ")
    assert post.body == ""


def test_article_ignore_un_lien_video_residuel() -> None:
    post = PostIn(title="T", body="Texte", video_url="https://youtu.be/dQw4w9WgXcQ")
    assert post.video_url is None


@pytest.mark.parametrize(
    "url",
    ["javascript:alert(1)", "data:text/html,<script>", "ftp://x.y/z", "youtube.com/x", "https://"],
)
def test_urls_non_http_refusees(url: str) -> None:
    with pytest.raises(ValidationError, match="http"):
        PostIn(title="T", body="Texte", cover_url=url)


def test_date_sans_fuseau_refusee() -> None:
    with pytest.raises(ValidationError, match="fuseau"):
        PostIn(title="T", body="Texte", published_at="2026-09-19T10:00:00")


def test_slug_explicite_valide() -> None:
    assert PostIn(title="T", body="x", slug="mon-slug-2").slug == "mon-slug-2"
    with pytest.raises(ValidationError):
        PostIn(title="T", body="x", slug="Mon Slug")


def test_source_et_etat_de_moderation_alignes_sur_le_schema() -> None:
    from app.db.schema import TABLES
    from app.models.post import POST_SOURCES, REVIEW_STATUSES

    posts = dict(TABLES["posts"])
    for allowed, column, default in (
        (POST_SOURCES, "source", "official"),
        (REVIEW_STATUSES, "review_status", "approved"),
    ):
        check = posts[column].split("IN (")[1].rstrip(")")
        assert check.replace("'", "").split(", ") == list(allowed)
        # Les actualités déjà en base restent officielles et publiables, sans migration de données.
        assert f"NOT NULL DEFAULT '{default}'" in posts[column]


def test_un_contributeur_ne_fixe_ni_la_date_ni_l_adresse() -> None:
    from app.models.post import CommunityPostIn

    data = CommunityPostIn.model_validate(
        {
            "title": "Récit",
            "body": "Texte",
            "published_at": "2020-01-01T00:00:00+00:00",
            "slug": "x",
        }
    )
    assert not hasattr(data, "published_at") and not hasattr(data, "slug")
    assert data.submit is False


def test_une_note_est_comprise_entre_1_et_5() -> None:
    from app.models.post import RatingIn

    assert RatingIn(score=1).score == 1 and RatingIn(score=5).score == 5
    for score in (0, 6):
        with pytest.raises(ValidationError):
            RatingIn(score=score)
