import { useState } from "react";

/*
  Drapeau depuis un code pays ISO à 2 lettres (« fr », « CH »…). Image plutôt
  qu'emoji : Windows n'affiche pas les emojis de drapeau (on y verrait « FR »).
  Images servies par flagcdn.com ; si le code est inconnu ou l'image
  indisponible, rien n'est affiché.
*/
export function Flag({ country, className }: { country: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const code = country?.trim().toLowerCase() ?? "";
  if (failed || !/^[a-z]{2}$/.test(code)) return null;
  return (
    <img
      src={`https://flagcdn.com/w40/${code}.png`}
      srcSet={`https://flagcdn.com/w80/${code}.png 2x`}
      alt=""
      aria-hidden="true"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className ?? "inline-block h-3 w-auto rounded-[2px] align-[-1px]"}
    />
  );
}
