import { createContext, useContext, useMemo, type KeyboardEvent } from "react";
import type { DirectoryEntry } from "@/lib/playerDirectory";

export type FicheContextValue = {
  /** Ouvre la fiche d'un joueur (le pseudo est mis dans `?joueur=` ; `known` évite un aller-retour si on l'a déjà). */
  openPlayer: (handle: string, known?: DirectoryEntry) => void;
  closePlayer: () => void;
  /** Pseudo de la fiche ouverte, ou null. */
  current: string | null;
};

export const FicheContext = createContext<FicheContextValue | null>(null);

export function useFiche(): FicheContextValue {
  const value = useContext(FicheContext);
  if (!value) throw new Error("FicheProvider is required");
  return value;
}

/**
 * Pour qu'un bloc entier (podium, ligne de tableau, barre, joueur d'un effectif) ouvre une fiche
 * au clic ou à la touche Entrée / Espace - comme le `data-player` du prototype.
 */
export function useFicheTrigger() {
  const { openPlayer } = useFiche();
  return useMemo(
    () =>
      (handle: string, known?: DirectoryEntry) => ({
        role: "button" as const,
        tabIndex: 0,
        onClick: () => openPlayer(handle, known),
        onKeyDown: (event: KeyboardEvent) => {
          if (event.target !== event.currentTarget) return; // un lien ou bouton imbriqué garde son comportement
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPlayer(handle, known);
          }
        },
      }),
    [openPlayer],
  );
}
