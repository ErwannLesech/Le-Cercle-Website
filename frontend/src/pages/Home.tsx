import { Hero } from "@/components/home/Hero";
import {
  CreatorsSection,
  EventsSection,
  LadderSection,
  NewsSection,
  PartnersSection,
  RecruitmentSection,
  UpcomingStrip,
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
      <NewsSection />
      <EventsSection />
      <LadderSection />
      <CreatorsSection />
      <PartnersSection />
      <RecruitmentSection />
      <UpcomingStrip />
    </main>
  );
}
