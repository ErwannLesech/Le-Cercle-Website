import { Link, useSearchParams } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InkWash, SnakeRing } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { VALUES, HOME_COPY, pick } from "@/data/about";
import type { Creator } from "@/data/creators";
import { useCreators } from "@/hooks/useCreators";
import { HeroSpotlight } from "./HeroSpotlight";

export function Hero() {
  const { t } = useI18n();
  const { creators } = useCreators();
  const [params] = useSearchParams();
  const demo = demoCreators(params.get("demo"));
  const liveCreators = demo.length > 0 ? demo : (creators ?? []).filter((creator) => creator.is_live);
  return (
    <section className="hero-section relative overflow-hidden border-b border-border">
      <InkWash />
      <div className="site-container hero-grid relative grid items-center gap-12 py-16 lg:grid-cols-[1fr_1fr] lg:py-14">
        <div className="relative z-10">
          <SnakeRing
            className="absolute -left-16 top-1/2 -z-10 size-[min(72vw,570px)] -translate-y-1/2 text-foreground opacity-10"
          />
          <p className="mb-5 text-xs font-semibold uppercase tracking-[.2em] text-primary">{t.heroOverline}</p>
          <h1 className="font-display text-[clamp(3rem,8vw,7rem)] leading-[.86] tracking-[.01em]">{t.heroTitle}</h1>
          <Values />
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">{t.heroTagline}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href="https://discord.gg/placeholder" target="_blank" rel="noreferrer">
                <FaDiscord />
                {t.joinDiscord}
              </a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to="/classement">
                {t.seeLadder}
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
        </div>
        <div className="relative z-10 justify-self-stretch">
          <HeroSpotlight liveCreators={liveCreators} />
        </div>
      </div>
    </section>
  );
}

/** Les trois valeurs, en trois mots, comme une devise : sobre, sans phrase. */
function Values() {
  const { locale } = useI18n();
  return (
    <ul aria-label={pick(HOME_COPY.values.label, locale)} className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1">
      {VALUES.map((value, index) => (
        <li key={index} className="flex items-center gap-4">
          {index > 0 && <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />}
          <span className="font-display text-2xl tracking-[.04em] sm:text-3xl">{pick(value, locale)}</span>
        </li>
      ))}
    </ul>
  );
}

/*
  TEMPORAIRE — aperçu du Hero avec des créateurs en direct, pour valider le rendu sans
  attendre un vrai live : ajouter `?demo=live` (un créateur) ou `?demo=lives` (trois) à
  l'adresse de l'accueil. À supprimer une fois le rendu validé (cette fonction, son appel
  dans Hero et l'import de useSearchParams).
*/
const DEMO_CREATORS: Creator[] = ["Aton", "R-One", "Kaelis"].map((handle, index) => ({
  id: `demo-${index}`,
  handle,
  twitch_login: `demo_${handle.toLowerCase()}`,
  avatar_url: null,
  game: "League of Legends",
  role: null,
  role_en: null,
  description: null,
  description_en: null,
  socials: {},
  is_live: true,
}));

function demoCreators(mode: string | null): Creator[] {
  return mode === "live" ? DEMO_CREATORS.slice(0, 1) : mode === "lives" ? DEMO_CREATORS : [];
}
