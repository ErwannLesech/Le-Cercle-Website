import { useFicheTrigger } from "@/components/fiche/useFiche";
import { useI18n } from "@/contexts/AppProviders";
import type { RiotAccount } from "@/data/riot";

/** Pseudo affiché : celui du joueur rattaché (le même pour tous ses comptes), à défaut le nom du compte. */
export const accountName = (account: RiotAccount) => account.player?.handle ?? account.display_name;

/**
 * Props à poser sur un bloc cliquable qui ouvre la fiche d'un compte. Rien si le compte n'a pas de fiche publique : seuls
 * les comptes d'un joueur rattaché à une équipe en ont une (règle du classement avant la refonte, jamais de fiche
 * pour la communauté).
 */
export function useAccountTrigger() {
  const { t } = useI18n();
  const trigger = useFicheTrigger();
  return (account: RiotAccount) => {
    const player = account.player;
    return player?.team_slug
      ? { ...trigger(player.handle), "aria-label": t.teams.openPlayer.replace("%s", player.handle) }
      : {};
  };
}
