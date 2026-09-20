import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "success" | "error";
type Toast = { id: number; message: string; variant: Variant };

type ToastContextValue = { notify: (message: string, variant?: Variant) => void };
const ToastContext = createContext<ToastContextValue | null>(null);

const DURATION_MS = 4000;
const ICON: Record<Variant, typeof CheckCircle2> = { success: CheckCircle2, error: CircleAlert };

/**
 * Bandeaux de confirmation flottants (position fixe, hors du flux normal) :
 * remplace les messages inline qui décalaient la mise en page à
 * l'apparition/disparition (cf. l'ancien bandeau "Enregistré…" de l'admin).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((message: string, variant: Variant = "success") => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message, variant }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), DURATION_MS);
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4"
      >
        <AnimatePresence>
          {toasts.map(({ id, message, variant }) => {
            const Icon = ICON[variant];
            return (
              <motion.div
                key={id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className={cn(
                  "pointer-events-auto flex items-center gap-2 border bg-background px-4 py-2.5 text-sm shadow-lg",
                  variant === "error" ? "border-primary/60" : "border-border",
                )}
              >
                <Icon className={cn("size-4 shrink-0", variant === "error" ? "text-primary" : "text-foreground")} />
                {message}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error("ToastProvider is required");
  return value;
}
