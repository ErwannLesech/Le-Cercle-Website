import { useRef, useState } from "react";
import { ExternalLink, FileText, Trash2, Upload } from "lucide-react";
import { Field } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { uploadDocument } from "@/data/media";

/** Taille maximale d'un document importé (miroir de MAX_DOCUMENT_BYTES, backend services/media.py). */
const MAX_DOCUMENT_MB = 10;

/**
 * Champ « document » de l'administration : un PDF importé sur le site (le backend renvoie une adresse
 * `/media/….pdf`), que les visiteurs téléchargent depuis la page. Vide : aucun document.
 */
export function DocumentField({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  /** Adresse du document importé, ou chaîne vide. */
  value: string;
  onChange: (value: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setError(null);
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Seul un document PDF est accepté.");
      return;
    }
    if (file.size > MAX_DOCUMENT_MB * 1024 * 1024) {
      setError(`Fichier trop volumineux (max ${MAX_DOCUMENT_MB} Mo).`);
      return;
    }
    setUploading(true);
    try {
      onChange((await uploadDocument(file)).url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "L’import a échoué.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Field id={id} label={label} hint={`${hint} - PDF, ${MAX_DOCUMENT_MB} Mo maximum.`} error={error ?? undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="h-10 shrink-0 px-3" disabled={uploading} onClick={() => fileRef.current?.click()}>
          <Upload />
          {uploading ? "Import…" : value ? "Remplacer le PDF" : "Importer un PDF"}
        </Button>
        <input
          ref={fileRef}
          id={id}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        {value && (
          <>
            <a
              href={value}
              target="_blank"
              rel="noopener"
              className="inline-flex min-w-0 items-center gap-1.5 text-sm underline-offset-4 hover:underline"
            >
              <FileText className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Document importé</span>
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </a>
            <Button type="button" variant="ghost" size="icon" aria-label="Retirer le document" onClick={() => onChange("")}>
              <Trash2 />
            </Button>
          </>
        )}
      </div>
    </Field>
  );
}
