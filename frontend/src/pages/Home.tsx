import { AboutSection } from "@/components/home/About";
import { Hero } from "@/components/home/Hero";
import { KeyFigures } from "@/components/home/KeyFigures";
import {
  CreatorsSection,
  EventsSection,
  LadderSection,
  NewsSection,
  PartnersSection,
  RecruitmentSection,
} from "@/components/home/Sections";
import { usePageMeta } from "@/hooks/usePageMeta";

export function Home() {
  usePageMeta(
    "Le Cercle — Structure esport & communauté",
    "Le Cercle réunit compétition esport, communauté, créateurs et classement SoloQ.",
  );
  return (
    <main id="main-content">
      <Hero />
      <KeyFigures />
      <AboutSection />
      <LadderSection />
      <CreatorsSection />
      <EventsSection />
      <NewsSection />
      <PartnersSection />
      <RecruitmentSection />
    </main>
  );
}
