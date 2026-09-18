import { Link } from "react-router-dom";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { Logo } from "@/components/brand/Logo";
import { visibleNavItems } from "@/nav/navItems";
import { useI18n } from "@/contexts/AppProviders";
import { RIOT_LEGAL_DISCLAIMER } from "@/legal/riotDisclaimer";

const socials = [
  { Icon: FaXTwitter, label: "X" },
  { Icon: FaTiktok, label: "TikTok" },
  { Icon: FaYoutube, label: "YouTube" },
  { Icon: FaTwitch, label: "Twitch" },
  { Icon: FaDiscord, label: "Discord" },
  { Icon: FaInstagram, label: "Instagram" },
];

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-border bg-surface">
      <div className="site-container py-12">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm text-muted-foreground">{t.footerTagline}</p>
            <div className="mt-6 flex gap-2" aria-label={t.socialLabel}>
              {socials.map(({ Icon, label }) => (
                <a
                  key={label}
                  href="https://example.com"
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${label} — ${t.external}`}
                  className="grid size-9 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:border-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon />
                </a>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[.16em]">{t.site}</h2>
            <ul className="mt-4 space-y-2">
              {visibleNavItems
                .filter((i) => i.href && i.key !== "home")
                .map((i) => (
                  <li key={i.key}>
                    <Link to={i.href ?? "/"} className="text-sm text-muted-foreground hover:text-foreground">
                      {t.nav[i.key]}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[.16em]">{t.legal}</h2>
            <ul className="mt-4 space-y-2">
              {t.legalLinks.map((label) => (
                <li key={label}>
                  <a href="#" className="text-sm text-muted-foreground hover:text-foreground">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[.16em]">{t.contact}</h2>
            <a href="mailto:contact@lecercle.example" className="mt-4 block text-sm text-muted-foreground hover:text-foreground">
              contact@lecercle.example
            </a>
          </div>
        </div>
        <div className="mt-12 border-t border-border pt-6">
          <p className="text-xs text-muted-foreground">{t.copyright}</p>
          {/* Contrainte n°2 du CLAUDE.md — texte exact, sourcé sur docs/riot-legal-disclaimer.txt */}
          <p className="mt-4 max-w-5xl text-[10px] leading-relaxed text-muted-foreground">{RIOT_LEGAL_DISCLAIMER}</p>
        </div>
      </div>
    </footer>
  );
}
