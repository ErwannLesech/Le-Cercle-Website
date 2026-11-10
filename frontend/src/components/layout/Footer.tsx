import { Link } from "react-router-dom";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { Handshake, Mail, UserPlus } from "lucide-react";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { DISCORD_URL, SOCIAL_LINKS, type SocialKey } from "@/data/socials";
import { VALUES, pick } from "@/data/about";
import { useFeatures, useI18n } from "@/contexts/AppProviders";
import { COACHING_LEGAL_ORDER, LEGAL_ORDER, LEGAL_PATHS, legalDocuments } from "@/legal/documents";
import { LEGAL_ENTITY } from "@/legal/entity";
import { RIOT_LEGAL_DISCLAIMER } from "@/legal/riotDisclaimer";
import { navItemsFor } from "@/nav/navItems";

/* Discord a déjà sa ligne dans le bloc Contact : la rangée d'icônes ne reprend que les autres réseaux. */
const SOCIAL_ICONS: Partial<Record<SocialKey, typeof FaXTwitter>> = {
  x: FaXTwitter,
  instagram: FaInstagram,
  tiktok: FaTiktok,
  twitch: FaTwitch,
  youtube: FaYoutube,
};

/* Partenaires et recrutement sont les deux portes « écrire au Cercle » : elles vivent sous Contact, pas dans la navigation. */
const CONTACT_KEYS = ["partners", "recruitment"];

/*
  Pied de page de la DA : la crête d'encre (foot.webp), la marque, la navigation, les moyens de contacter
  le Cercle, les pages légales, puis le copyright en bas à gauche. Le disclaimer légal Riot est OBLIGATOIRE sur
  toutes les pages (contrainte n°2 du CLAUDE.md, texte exact dans docs/riot-legal-disclaimer.txt) : il reste
  ici, sous la ligne de copyright. L'adresse de contact vient de legal/entity.ts (source unique).
*/
export function Footer() {
  const { t, locale } = useI18n();
  const features = useFeatures();
  const coachingVisible = features.coaching;
  const visibleNavItems = navItemsFor(features);
  const f = t.da.footer;
  const showContact = (key: string) => visibleNavItems.some((item) => item.key === key && item.href);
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
          <ul className="f-socials" aria-label={t.socialLabel}>
            {SOCIAL_LINKS.map((link) => {
              const Icon = SOCIAL_ICONS[link.key];
              if (!Icon) return null;
              const name = link.handle ? `${link.label} ${link.handle}` : link.label;
              return (
                <li key={link.key}>
                  <a href={link.url} target="_blank" rel="noreferrer" aria-label={name} title={name}>
                    <Icon aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
        <nav className="f-col" aria-label={f.navLabel}>
          <span className="f-label">{f.navLabel}</span>
          <ul className="f-links">
            {visibleNavItems
              .filter((item) => item.href && !CONTACT_KEYS.includes(item.key))
              .map((item) => (
                <li key={item.key}>
                  <Link to={item.href ?? "/"}>{t.nav[item.key]}</Link>
                </li>
              ))}
          </ul>
        </nav>
        <div className="f-side">
          <span className="f-label">{f.contactTitle}</span>
          <ul className="f-contact">
            <li>
              <a href={DISCORD_URL} target="_blank" rel="noreferrer">
                <FaDiscord aria-hidden="true" />
                <span>
                  <b>{f.discord.title}</b>
                  <small>{f.discord.hint}</small>
                </span>
              </a>
            </li>
            <li>
              <a href={`mailto:${LEGAL_ENTITY.contactEmail}`}>
                <Mail aria-hidden="true" />
                <span>
                  <b>{f.email.title}</b>
                  <small>{LEGAL_ENTITY.contactEmail}</small>
                </span>
              </a>
            </li>
            {showContact("partners") && (
              <li>
                <Link to="/partenaires">
                  <Handshake aria-hidden="true" />
                  <span>
                    <b>{f.partners.title}</b>
                    <small>{f.partners.hint}</small>
                  </span>
                </Link>
              </li>
            )}
            {showContact("recruitment") && (
              <li>
                <Link to="/recrutement">
                  <UserPlus aria-hidden="true" />
                  <span>
                    <b>{f.recruitment.title}</b>
                    <small>{f.recruitment.hint}</small>
                  </span>
                </Link>
              </li>
            )}
          </ul>
        </div>
        <nav className="f-col" aria-label={f.legalLabel}>
          <span className="f-label">{t.legal}</span>
          <ul className="f-links">
            {LEGAL_ORDER.map((kind, index) => (
              <li key={kind}>
                <Link to={LEGAL_PATHS[kind]}>{t.legalLinks[index]}</Link>
              </li>
            ))}
            {/* Textes du coaching : seulement pour les visiteurs qui voient le coaching. */}
            {coachingVisible &&
              COACHING_LEGAL_ORDER.map((kind) => (
                <li key={kind}>
                  <Link to={LEGAL_PATHS[kind]}>{legalDocuments[locale][kind].title}</Link>
                </li>
              ))}
          </ul>
        </nav>
      </div>
      <div className="wrap fbot">
        <span>
          {t.copyright} · {t.da.footerSeason}
        </span>
        <p>{RIOT_LEGAL_DISCLAIMER}</p>
      </div>
    </footer>
  );
}
