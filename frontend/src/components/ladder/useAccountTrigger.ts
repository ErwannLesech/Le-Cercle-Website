import { useFicheTrigger } from "@/components/fiche/useFiche";
import { useI18n } from "@/contexts/AppProviders";
import type { RiotAccount } from "@/data/riot";

/** Pseudo affiché : celui du joueur rattaché (le même pour tous ses comptes), à défaut le nom du compte. */
export const accountName = (account: RiotAccount) => account.player?.handle ?? account.display_name;

/**
 * Props à poser sur un bloc cliquable qui ouvre la fiche d'un compte. Rien si le compte n'est rattaché à aucun joueur ;
 * un joueur de la communauté, sans équipe, a lui aussi une fiche (décision du 2026-10-09).
 */
export function useAccountTrigger() {
  const { t } = useI18n();
  const trigger = useFicheTrigger();
  return (account: RiotAccount) => {
    const player = account.player;
    return player
      ? { ...trigger(player.handle), "aria-label": t.teams.openPlayer.replace("%s", player.handle) }
      : {};
  };
}
