import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { scrollToTop } from "@/lib/motion";

/** Remonte en haut de page à chaque changement de page (sauf ancre #... : le navigateur gère). */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) scrollToTop(true);
  }, [pathname, hash]);

  return null;
}
