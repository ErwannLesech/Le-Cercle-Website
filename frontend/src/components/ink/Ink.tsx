import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export function Enso({ hero = false, className }: { hero?: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 240" className={cn(hero ? "hero-enso" : "logo-enso", className)}>
      <circle
        cx="120"
        cy="120"
        r="91"
        fill="none"
        stroke="currentColor"
        strokeWidth={hero ? 13 : 22}
        strokeLinecap="round"
        strokeDasharray="545 28"
        transform="rotate(-34 120 120)"
      />
    </svg>
  );
}

/*
  Anneau « serpent » : un cercle ouvert comme le C du logo (ouverture en haut à
  droite), la tête du serpent au bout. Se trace tout seul (cf. .snake-ring).
  Les trois anneaux concentriques restent propres à la page Partenaires.
*/
/** Part du cercle laissée ouverte (l'ouverture du « C »). */
export const SNAKE_GAP = 0.21;
/** Le corps commence sous le flanc droit, comme la queue du logo (degrés, sens horaire depuis 3 h). */
export const SNAKE_TILT = 40;

/**
 * Tête de serpent, triangulaire, au bout d'un anneau. Elle est dessinée au départ du tracé (3 h)
 * puis tournée autour du centre en même temps que l'anneau se trace (cf. .snake-head) : elle reste
 * donc collée au bout du corps du début à la fin. `delay` = décalage du tracé de l'anneau, en secondes.
 */
export function SnakeHead({
  cx,
  cy,
  r,
  size,
  delay = 0,
  className,
}: {
  cx: number;
  cy: number;
  r: number;
  size: number;
  delay?: number;
  className?: string;
}) {
  const u = size;
  // Repère local : x dans le sens de la marche, y vers l'intérieur du cercle. Losange arrondi du
  // logo : plus large que le corps, museau légèrement baissé.
  const shape = `M ${-0.3 * u} ${-0.15 * u} L ${0.4 * u} ${-0.58 * u} L ${1.4 * u} ${0.1 * u} L ${0.5 * u} ${0.55 * u} L ${-0.1 * u} ${0.30 * u} Z`;
  return (
    <g
      className={cn("snake-head", className)}
      style={{ "--snake-sweep": `${360 * (1 - SNAKE_GAP)}deg`, animationDelay: `${delay}s` } as CSSProperties}
    >
      <g transform={`translate(${cx + r} ${cy}) rotate(90) rotate(-22)`}>
        <path d={shape} fill="currentColor" stroke="currentColor" strokeWidth={0.4 * u} strokeLinejoin="round" />
        <circle cx={0.75 * u} cy={-0.15 * u} r={0.11 * u} fill="var(--background)" />
      </g>
    </g>
  );
}

export function SnakeRing({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 240" className={cn("snake-ring", className)}>
      <g transform={`rotate(${SNAKE_TILT} 120 120)`}>
        <circle cx="120" cy="120" r="80" pathLength="100" fill="none" stroke="currentColor" strokeWidth="30" />
        <SnakeHead cx={120} cy={120} r={80} size={30} />
      </g>
    </svg>
  );
}

export function BrushUnderline({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 96 7" preserveAspectRatio="none" className={cn("brush-underline", className)}>
      <path d="M1 3.5 H95" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function InkWash() {
  return <div aria-hidden="true" className="ink-wash" />;
}

export function Hanko() {
  return (
    <div aria-hidden="true" className="hanko">
      円
    </div>
  );
}
