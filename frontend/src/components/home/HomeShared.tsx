import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { BrushUnderline } from "@/components/ink/Ink";
import type { EnabledPath } from "@/nav/navItems";
import { useI18n } from "@/contexts/AppProviders";

export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: reduce ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function SectionHeader({
  index,
  title,
  viewAllHref,
}: {
  index: string;
  title: string;
  viewAllHref?: EnabledPath;
}) {
  const { t } = useI18n();
  return (
    <div className="mb-8">
      <div className="mb-4 flex items-center gap-4">
        <span className="font-display text-sm text-primary">{index}</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="flex items-end justify-between gap-4">
        <div className="relative">
          <h2 className="font-display text-3xl sm:text-4xl">{title}</h2>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        {viewAllHref && (
          <Link
            to={viewAllHref}
            className="shrink-0 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t.viewAll}
          </Link>
        )}
      </div>
    </div>
  );
}
