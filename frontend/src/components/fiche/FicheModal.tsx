import { useEffect, useMemo, useRef } from "react";
import { useI18n } from "@/contexts/AppProviders";
import { toFiche } from "@/lib/fiche";
import { lockScroll, unlockScroll } from "@/lib/motion";
import type { DirectoryEntry } from "@/lib/playerDirectory";
import { FicheCard } from "./FicheCard";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Fiche joueur, au centre de l'écran. Se ferme avec Échap, la croix ou un clic sur le fond. Le défilement de
 * la page est bloqué pendant l'ouverture, le focus reste dans la fiche, puis revient là où il était.
 */
export function FicheModal({ entry, onClose }: { entry: DirectoryEntry; onClose: () => void }) {
  const { t, locale } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const fiche = useMemo(
    () => toFiche(entry.player, entry.team, locale, { positions: t.teams.positions, tiers: t.teams.tiers }),
    [entry, locale, t.teams.positions, t.teams.tiers],
  );

  useEffect(() => {
    lockScroll();
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlockScroll();
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fiche">
      <div className="fi-back" onClick={onClose} />
      <article
        ref={panel}
        className="fi-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t.da.fiche.dialog.replace("%s", fiche.name)}
        data-lenis-prevent
      >
        <FicheCard fiche={fiche} onClose={onClose} />
      </article>
    </div>
  );
}
