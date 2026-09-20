import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Confirmation avant suppression définitive (aucune corbeille : suppression réelle). */
export function ConfirmDelete({
  title,
  onClose,
  onConfirm,
  question = "Supprimer cette actualité ?",
  consequence = "sera supprimée définitivement, sans possibilité de la récupérer.",
}: {
  /** Titre de l'élément à supprimer ; null = fenêtre fermée. */
  title: string | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  /** Question posée et suite de « « titre » … » : à accorder avec l'élément supprimé. */
  question?: string;
  consequence?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "La suppression a échoué.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={title !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{question}</DialogTitle>
          <DialogDescription>
            « {title} » {consequence}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-primary">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button onClick={confirm} disabled={busy}>
            {busy ? "Suppression…" : "Supprimer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
