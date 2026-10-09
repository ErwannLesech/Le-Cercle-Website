import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { AboutSection } from "@/components/home/About";
import { Hero } from "@/components/home/Hero";
import { LadderSection, PartnersStrip, RecruitBand, TeamsSection } from "@/components/home/Sections";
import { Spotlight } from "@/components/home/Spotlight";
import type { Creator } from "@/data/creators";
import { listPartners } from "@/data/partners";
import { useAsync } from "@/hooks/useAsync";
import { useCreators } from "@/hooks/useCreators";
import { useEvents, useHighlights } from "@/hooks/useEvents";
import { useLadder } from "@/hooks/useLadder";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useContentMotion } from "@/hooks/usePageMotion";
import { useTeams } from "@/hooks/useTeams";

/*
  Accueil (DA « Saison 1 ») : le hero paysage, le panneau « À la une » (directs, événements, actualités), puis
  Équipes, Classement, Recrutement, [Partenaires], et « La structure » en dernier (sans numérotation). Mêmes sections et
  mêmes données qu'avant la refonte ; les partenaires, absents du prototype, gardent leur place (bande de logos).
*/
export function Home() {
  usePageMeta(
    "Le Cercle Esport - Structure esport League of Legends (France)",
    "Le Cercle est une structure esport française sur League of Legends : équipes, classement SoloQ de la communauté, événements, créateurs de contenu et recrutement.",
  );
  const root = useRef<HTMLElement>(null);
  const { creators } = useCreators();
  const [params] = useSearchParams();
  const demo = demoCreators(params.get("demo"));
  const liveCreators = demo.length > 0 ? demo : (creators ?? []).filter((creator) => creator.is_live);
  const { data: partners } = useAsync(listPartners, []);

  // Les blocs qui apparaissent au scroll n'existent qu'une fois leurs données chargées : on relance l'animation alors.
  const { teams } = useTeams();
  const { accounts } = useLadder();
  const { events } = useEvents();
  const { ready } = useHighlights();
  useContentMotion(root, [teams?.length, accounts?.length, events?.length, creators?.length, partners?.length, ready]);

  return (
    <main id="main-content" ref={root}>
      <Hero />
      <Spotlight liveCreators={liveCreators} />
      <TeamsSection />
      <LadderSection />
      <RecruitBand />
      <PartnersStrip partners={partners ?? []} />
      <AboutSection />
    </main>
  );
}

/*
  TEMPORAIRE - aperçu du Hero avec des créateurs en direct, pour valider le rendu sans
  attendre un vrai live : ajouter `?demo=live` (un créateur) ou `?demo=lives` (trois) à
  l'adresse de l'accueil. À supprimer une fois le rendu validé (cette fonction, son appel
  ci-dessus et l'import de useSearchParams).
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
