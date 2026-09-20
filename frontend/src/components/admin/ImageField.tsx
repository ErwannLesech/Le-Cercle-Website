import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { uploadMedia } from "@/data/media";
import { ACCEPTED_IMAGE_TYPES, isImageUrl, MAX_UPLOAD_MB } from "@/lib/validation";
import { cn } from "@/lib/utils";

/**
 * Champ « image » de l'administration : un lien, ou un fichier importé (envoyé
 * au backend, qui renvoie une adresse `/media/…`), avec aperçu.
 */
export function ImageField({
  id,
  label,
  hint,
  value,
  onChange,
  error,
  previewClassName,
  previewAlt,
}: {
  id: string;
  label: string;
  /** Début de l'aide ; les formats et la taille maximale sont ajoutés à la suite. */
  hint: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Cadre de l'aperçu (proportions, fond, ajustement de l'image). */
  previewClassName?: string;
  previewAlt: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setUploadError(null);
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setUploadError("Format non pris en charge (JPG, PNG, WEBP ou GIF).");
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setUploadError(`Fichier trop volumineux (max ${MAX_UPLOAD_MB} Mo).`);
      return;
    }
    setUploading(true);
    try {
      const { url } = await uploadMedia(file);
      onChange(url);
    } catch (failure) {
      setUploadError(failure instanceof Error ? failure.message : "L’import a échoué.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const message = error ?? uploadError ?? undefined;
  return (
    <Field
      id={id}
      label={label}
      hint={`${hint} — JPG, PNG, WEBP ou GIF, ${MAX_UPLOAD_MB} Mo maximum.`}
      error={message}
    >
      <div className="flex gap-2">
        <input
          id={id}
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(inputClass, "h-10")}
          {...(error ? { "aria-invalid": true, "aria-describedby": `${id}-message` } : {})}
        />
        <Button
          type="button"
          variant="outline"
          className="h-10 shrink-0 px-3"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
        >
          <Upload />
          {uploading ? "Import…" : "Importer"}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES.join(",")}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </div>
      {isImageUrl(value) && (
        <img
          key={value}
          src={value.trim()}
          alt={previewAlt}
          referrerPolicy="no-referrer"
          onError={(e) => (e.currentTarget.style.display = "none")}
          className={cn("mt-3 w-full border border-border", previewClassName ?? "aspect-[16/9] object-cover")}
        />
      )}
    </Field>
  );
}
