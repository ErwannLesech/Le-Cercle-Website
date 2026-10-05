import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import type { NavKey } from "@/nav/navItems";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { usePageMeta } from "@/hooks/usePageMeta";

type ComingSoonPage = Exclude<NavKey, "home" | "merch" | "coaching">;

export function ComingSoon({ page }: { page: ComingSoonPage }) {
  const { t } = useI18n();
  const label = page === "ladder" ? t.sections.ladder : t.nav[page];
  usePageMeta(`${label} — Le Cercle`, t.constructionCopy, { noindex: true });
  return (
    <main id="main-content" className="site-container grid min-h-[65svh] place-items-center py-24 text-center">
      <div>
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
        <h1 className="mt-4 font-display text-5xl sm:text-7xl">{label}</h1>
        <BrushUnderline className="mx-auto mt-3 h-2 w-28 text-primary" />
        <p className="mt-8 text-lg">{t.construction}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t.constructionCopy}</p>
        <Button asChild variant="outline" className="mt-8">
          <Link to="/">
            <ArrowLeft />
            {t.backHome}
          </Link>
        </Button>
      </div>
    </main>
  );
}
