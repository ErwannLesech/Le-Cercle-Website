import { motion, useReducedMotion } from "framer-motion";
import { PARTNER_TIERS, type PartnerTier } from "@/data/partners";
import { cn } from "@/lib/utils";
import { SNAKE_GAP, SnakeHead } from "@/components/ink/Ink";

/*
  Le Cercle = un cercle : les niveaux de partenariat sont des anneaux
  concentriques, le partenaire principal au centre et les soutiens sur l'anneau
  extérieur. Même ordre et mêmes teintes que PARTNER_TIERS.
*/
const RINGS: Record<PartnerTier, { r: number; width: number; rotate: number; tone: string }> = {
  title: { r: 34, width: 14, rotate: 0, tone: "text-primary" },
  official: { r: 84, width: 8, rotate: 0, tone: "text-foreground" },
  supporter: { r: 132, width: 4, rotate: 0, tone: "text-foreground/45" },
};

/*
  Illustration de la page : un ensō par niveau, tracé l'un après l'autre. Décorative.
  Tracé par framer-motion (pathLength) plutôt que par une animation CSS de
  stroke-dashoffset : Chromium ne repeint pas correctement ce dernier (l'anneau
  restait figé sur ses premières images).
*/
export function PartnerRings({ active, className }: { active: PartnerTier[]; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <svg aria-hidden="true" viewBox="0 0 288 288" className={cn("w-full", className)}>
      {PARTNER_TIERS.map((tier, index) => {
        const { r, width, rotate, tone } = RINGS[tier];
        return (
          <motion.circle
            key={tier}
            cx="144"
            cy="144"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth={width}
            strokeLinecap="round"
            transform={`rotate(${rotate} 144 144)`}
            className={tone}
            // Les anneaux restent ouverts au même endroit que le C du logo, la tête du serpent au bout du dernier.
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1 - SNAKE_GAP, opacity: active.includes(tier) ? 1 : 0.25 }}
            transition={{ duration: 1.6, delay: index * 0.45, ease: [0.22, 1, 0.36, 1], opacity: { duration: 0.2, delay: index * 0.45 } }}
          />
        );
      })}
      <SnakeHead
        cx={144}
        cy={144}
        r={RINGS.supporter.r}
        size={9}
        delay={PARTNER_TIERS.indexOf("supporter") * 0.45}
        className={cn("text-foreground transition-opacity", active.includes("supporter") ? "opacity-100" : "opacity-25")}
      />
      <circle cx="144" cy="144" r="5" className="fill-primary" />
    </svg>
  );
}

/** Pastille de trois anneaux dont un seul (celui du niveau) est en rouge. */
export function TierMark({ tier, className }: { tier: PartnerTier; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" strokeWidth="1.5" className={cn("size-6 shrink-0", className)}>
      {PARTNER_TIERS.map((key, index) => (
        <circle
          key={key}
          cx="12"
          cy="12"
          r={3 + index * 3.8}
          stroke="currentColor"
          className={key === tier ? "text-primary" : "text-foreground/20"}
        />
      ))}
    </svg>
  );
}
