import { AboutSection } from "@/components/home/About";
import { Hero } from "@/components/home/Hero";
import { LadderSection, PartnersRecruitSection, TeamsSection } from "@/components/home/Sections";
import { usePageMeta } from "@/hooks/usePageMeta";

/*
  Accueil : le Hero (encart à la une, directs, valeurs) donne accès aux actualités, aux
  événements et aux créateurs ; le reste renvoie vers les équipes, le classement, les
  partenaires et le recrutement, puis « La structure » en dernier.
*/
export function Home() {
  usePageMeta(
    "Le Cercle — Structure esport & communauté",
    "Le Cercle réunit compétition esport, communauté, créateurs et classement SoloQ.",
  );
  return (
    <main id="main-content">
      <Hero />
      <TeamsSection />
      <LadderSection />
      <PartnersRecruitSection />
      <AboutSection />
    </main>
  );
}
