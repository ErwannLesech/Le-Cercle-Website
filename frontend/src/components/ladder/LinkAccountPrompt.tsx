import { Link } from "react-router-dom";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { fetchMyPlayer } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";

/** Ancre de la section « comptes Riot » de la page Compte (cf. pages/Account.tsx). */
export const RIOT_SECTION_HASH = "comptes-riot";

/*
  Invitation à lier son compte Riot, sous le bouton « Actualiser » : seuls les comptes liés apparaissent au
  classement. Le lien mène à la section Riot de la page Compte (mise en évidence là-bas). Elle se masque dès que la
  personne connectée a déjà au moins un compte lié ; un visiteur non connecté la voit toujours (la page Compte
  le renvoie vers la connexion, l'ancre est conservée).
*/
export function LinkAccountPrompt() {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const { data: player, loading } = useAsync(async () => (user ? fetchMyPlayer() : null), [user?.id]);

  if (!authReady || (user && loading)) return null;
  if (player && player.accounts.length > 0) return null;

  return (
    <p className="fresh-link">
      {t.ladderPage.linkPrompt.text}{" "}
      <Link to={`/compte#${RIOT_SECTION_HASH}`}>{t.ladderPage.linkPrompt.cta}</Link>
    </p>
  );
}
