import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { findEntry, loadDirectory, type DirectoryEntry } from "@/lib/playerDirectory";
import { FicheContext, type FicheContextValue } from "./useFiche";
import { FicheModal } from "./FicheModal";

/*
  La fiche joueur est une modale globale pilotée par l'adresse : `?joueur=<pseudo>` (paramètre déjà utilisé par
  la page Classement → fiche d'équipe). L'ouvrir ajoute le paramètre, la fermer le retire - les liens restent
  donc partageables, et le bouton « précédent » du navigateur ferme la fiche.

  Cas d'un lien partagé (`/classement?joueur=Mage`) : le joueur est retrouvé dans l'annuaire (équipes + staff sans
  équipe, cf. lib/playerDirectory.ts). Un pseudo inconnu ou non public est retiré de l'adresse, sans bruit.
*/

const PARAM = "joueur";
const TEAM_PATH = /^\/equipes\/([^/]+)/;

export function FicheProvider({ children }: { children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const handle = params.get(PARAM);
  const [entry, setEntry] = useState<DirectoryEntry | null>(null);
  // Fiche passée à openPlayer (l'appelant la connaît déjà) et marque « ouverte par un clic » (pas par un lien).
  const known = useRef<DirectoryEntry | null>(null);
  const pushed = useRef(false);

  useEffect(() => {
    if (!handle) {
      pushed.current = false;
      known.current = null;
      setEntry(null);
      return;
    }
    if (known.current?.player.handle === handle) {
      setEntry(known.current);
      return;
    }
    let active = true;
    const teamSlug = TEAM_PATH.exec(pathname)?.[1] ?? null;
    loadDirectory().then(
      (entries) => {
        if (!active) return;
        const found = findEntry(entries, handle, teamSlug);
        if (found) setEntry(found);
        else
          setParams(
            (previous) => {
              const next = new URLSearchParams(previous);
              next.delete(PARAM);
              return next;
            },
            { replace: true },
          );
      },
      () => active && setEntry(null),
    );
    return () => {
      active = false;
    };
    // `pathname` ne relance pas la recherche : la fiche suit le paramètre, pas la page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);

  const openPlayer = useCallback(
    (target: string, preset?: DirectoryEntry) => {
      known.current = preset ?? null;
      pushed.current = true;
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set(PARAM, target);
        return next;
      });
    },
    [setParams],
  );

  const closePlayer = useCallback(() => {
    if (pushed.current) {
      // Ouverte par un clic : on revient à l'entrée d'historique d'avant (le « précédent » du navigateur fait pareil).
      pushed.current = false;
      navigate(-1);
      return;
    }
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(PARAM);
        return next;
      },
      { replace: true },
    );
  }, [navigate, setParams]);

  const value = useMemo<FicheContextValue>(() => ({ openPlayer, closePlayer, current: handle }), [openPlayer, closePlayer, handle]);

  return (
    <FicheContext.Provider value={value}>
      {children}
      {handle && entry && <FicheModal key={entry.player.id} entry={entry} onClose={closePlayer} />}
    </FicheContext.Provider>
  );
}
