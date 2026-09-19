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

export function BrushUnderline({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 96 7" preserveAspectRatio="none" className={cn("brush-underline", className)}>
      <path d="M1 4.8C24 2.2 51 5.8 95 2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M10 6C39 4.6 70 5.5 88 3.7" fill="none" stroke="currentColor" strokeWidth=".8" opacity=".7" />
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
