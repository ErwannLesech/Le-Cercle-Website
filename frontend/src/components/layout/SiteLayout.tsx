import type { ReactNode } from "react";
import { Announcement } from "./Announcement";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { InkTransition } from "./InkTransition";
import { FicheProvider } from "@/components/fiche/FicheProvider";
import { useI18n } from "@/contexts/AppProviders";

export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <FicheProvider>
      <a href="#main-content" className="skip-link">
        {t.skip}
      </a>
      <InkTransition />
      <Announcement />
      <Header />
      {children}
      <Footer />
    </FicheProvider>
  );
}
