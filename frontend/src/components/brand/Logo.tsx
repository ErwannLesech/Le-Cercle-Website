import { Link } from "react-router-dom";
import { Enso } from "@/components/ink/Ink";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      className="group inline-flex shrink-0 items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Le Cercle"
    >
      <span className="relative grid size-8 place-items-center text-primary">
        <Enso />
        <span className="absolute size-1 rounded-full bg-foreground" />
      </span>
      {!compact && (
        <span className="font-display text-[18px] leading-none tracking-[0.08em] text-foreground">LE CERCLE</span>
      )}
    </Link>
  );
}
