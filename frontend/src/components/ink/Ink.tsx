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
  Anneaux « serpent » : trois cercles concentriques ouverts comme le C du logo
  (ouverture en haut à droite), la tête du serpent au bout de l'anneau extérieur.
  Les niveaux et la hiérarchie restent portés par les trois anneaux.
*/
/** Part du cercle laissée ouverte (l'ouverture du « C »). */
export const SNAKE_GAP = 0.16;

/** Tête de serpent posée à l'extrémité d'un anneau : ovale tourné dans le sens du tracé, avec son œil. */
export function SnakeHead({ cx, cy, r, size, className }: { cx: number; cy: number; r: number; size: number; className?: string }) {
  // Le tracé démarre à 3 h et tourne dans le sens horaire : il s'arrête à (1 − ouverture) de tour.
  const angle = 360 * (1 - SNAKE_GAP);
  const rad = (angle * Math.PI) / 180;
  const x = cx + r * Math.cos(rad);
  const y = cy + r * Math.sin(rad);
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle + 90})`} className={className}>
      <ellipse cx={size * 0.55} cy="0" rx={size * 1.7} ry={size} fill="currentColor" />
      <circle cx={size * 0.85} cy={-size * 0.3} r={size * 0.2} fill="var(--background)" />
    </g>
  );
}

export function SnakeRings({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 240" className={cn("snake-rings", className)}>
      {[
        { r: 100, width: 11 },
        { r: 68, width: 8 },
        { r: 38, width: 5 },
      ].map(({ r, width }) => (
        <circle
          key={r}
          cx="120"
          cy="120"
          r={r}
          pathLength="100"
          fill="none"
          stroke="currentColor"
          strokeWidth={width}
          strokeLinecap="round"
        />
      ))}
      <SnakeHead cx={120} cy={120} r={100} size={12} className="snake-head" />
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
