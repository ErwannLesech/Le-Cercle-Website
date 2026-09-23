import { motion, useReducedMotion } from "framer-motion";
import { PARTNER_TIERS, type PartnerTier } from "@/data/partners";
import { cn } from "@/lib/utils";
import { SNAKE_GAP, SNAKE_TILT, SnakeHead } from "@/components/ink/Ink";

/*
  Le Cercle = un cercle : les niveaux de partenariat sont des anneaux
  concentriques, le partenaire principal au centre et les soutiens sur l'anneau
  extérieur. Même ordre et mêmes teintes que PARTNER_TIERS.
*/
// `tilt` : départ du tracé (degrés depuis 3 h) ; `reverse` : tracé en sens inverse (anneau reflété en haut/bas : l'ouverture reste à droite).
// Les anneaux alternent de sens, toutes ouvertes à droite ; `alpha` remplace une couleur translucide (voir plus bas).
const RINGS: Record<PartnerTier, { r: number; width: number; tilt: number; reverse: boolean; tone: string; alpha: number }> = {
  title: { r: 34, width: 14, tilt: SNAKE_TILT, reverse: false, tone: "text-primary", alpha: 1 },
  official: { r: 84, width: 8, tilt: SNAKE_TILT, reverse: true, tone: "text-foreground", alpha: 1 },
  supporter: { r: 132, width: 4, tilt: SNAKE_TILT, reverse: false, tone: "text-foreground", alpha: 0.45 },
};

/*
  Illustration de la page : un ensō par niveau, tracé l'un après l'autre. Décorative.
  Tracé par framer-motion (pathLength) plutôt que par une animation CSS de
  stroke-dashoffset : Chromium ne repeint pas correctement ce dernier (l'anneau
  restait figé sur ses premières images).
  L'opacité est portée par un groupe (anneau + tête) et non par la couleur : sinon la
  tête, superposée au bout du corps, laisserait voir le trait dessous.
*/
export function PartnerRings({ active, className }: { active: PartnerTier[]; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <svg aria-hidden="true" viewBox="0 0 288 288" className={cn("w-full", className)}>
      {PARTNER_TIERS.map((tier, index) => {
        const { r, width, tilt, reverse, tone, alpha } = RINGS[tier];
        const delay = index * 0.45;
        const transform = `${reverse ? "translate(0 288) scale(1 -1) " : ""}rotate(${tilt} 144 144)`;
        return (
          <motion.g
            key={tier}
            transform={transform}
            className={tone}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: active.includes(tier) ? alpha : alpha * 0.25 }}
            transition={{ duration: 0.2, delay }}
          >
            <motion.circle
              cx="144"
              cy="144"
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth={width}
              initial={reduce ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 - SNAKE_GAP }}
              transition={{ duration: 1.6, delay, ease: [0.22, 1, 0.36, 1] }}
            />
            {tier === "supporter" && <SnakeHead cx={144} cy={144} r={r} size={11} delay={delay} />}
          </motion.g>
        );
      })}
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
