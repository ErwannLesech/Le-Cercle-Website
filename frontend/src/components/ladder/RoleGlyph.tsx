import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Icône de rôle (Community Dragon) recolorée en rouge encre via un masque CSS. */
export function RoleGlyph({ url, label, className }: { url: string; label: string; className?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("role-glyph", className)}
      style={{ "--icon": `url(${url})` } as CSSProperties}
    />
  );
}
