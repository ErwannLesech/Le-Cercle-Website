import type { ReactNode } from "react";
import { Announcement } from "./Announcement";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { PageTransition } from "./PageTransition";
import { useI18n } from "@/contexts/AppProviders";

export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      <a href="#main-content" className="skip-link">
        {t.skip}
      </a>
      <Announcement />
      <Navbar />
      <PageTransition>{children}</PageTransition>
      <Footer />
    </>
  );
}
