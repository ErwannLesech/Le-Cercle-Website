import { useState, type ImgHTMLAttributes, type ReactNode } from "react";

/**
 * Image d'un coach (photo, bannière) qui retombe sur `fallback` si l'adresse ne mène pas à une
 * image : lien vers une page web au lieu de l'image elle-même, lien expiré (Discord, Instagram…),
 * site qui refuse l'affichage ailleurs que chez lui. Sans référent, comme les autres images
 * externes du site (créateurs).
 */
export function SafeImage({
  src,
  fallback,
  ...img
}: { src: string | null | undefined; fallback: ReactNode } & Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError">) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return <>{fallback}</>;
  return <img alt="" {...img} src={src} referrerPolicy="no-referrer" onError={() => setFailed(src)} />;
}
