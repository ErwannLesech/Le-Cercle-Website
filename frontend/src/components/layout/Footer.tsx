import { Link } from "react-router-dom";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { DISCORD_URL } from "./Controls";
import { VALUES, pick } from "@/data/about";
import { useI18n } from "@/contexts/AppProviders";
import { RIOT_LEGAL_DISCLAIMER } from "@/legal/riotDisclaimer";
import { visibleNavItems } from "@/nav/navItems";

/*
  Pied de page de la DA : la crête d'encre (foot.webp), la marque, la navigation, un appel vers le Discord, puis
  la ligne légale. Le disclaimer légal Riot est OBLIGATOIRE sur toutes les pages (contrainte n°2 du CLAUDE.md,
  texte exact dans docs/riot-legal-disclaimer.txt) : il reste ici, sous la ligne de copyright.
*/
export function Footer() {
  const { t, locale } = useI18n();
  return (
    <footer className="site-footer">
      <img className="ridge" src="/img/foot.webp" alt="" loading="lazy" />
      <div className="wrap fgrid">
        <div className="f-brand">
          <div className="f-name">
            <img src={LOGO_WHITE} alt="" width={58} height={56} loading="lazy" />
            <span>LE CERCLE</span>
          </div>
          <p>{t.footerTagline}</p>
          <span className="f-values">{VALUES.map((value) => pick(value, locale)).join(" · ")}</span>
        </div>
        <nav aria-label={t.site}>
          {visibleNavItems
            .filter((item) => item.href)
            .map((item) => (
              <Link key={item.key} to={item.href ?? "/"}>
                {t.nav[item.key]}
              </Link>
            ))}
        </nav>
        <div className="f-side">
          <span className="f-label">{t.da.footerCommunity}</span>
          <a className="btn btn-light" href={DISCORD_URL} target="_blank" rel="noreferrer">
            {t.joinDiscord}
          </a>
          <a className="f-mail" href="mailto:contact@lecercle.example">
            {t.contact} : contact@lecercle.example
          </a>
        </div>
      </div>
      <div className="wrap fbot">
        <span>
          {t.copyright} · {t.da.footerSeason}
        </span>
        <ul className="f-legal">
          {t.legalLinks.map((label) => (
            <li key={label}>
              <a href="#">{label}</a>
            </li>
          ))}
        </ul>
      </div>
      <div className="wrap f-riot">
        <p>{RIOT_LEGAL_DISCLAIMER}</p>
      </div>
    </footer>
  );
}
