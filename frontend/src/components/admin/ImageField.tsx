import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { uploadMedia } from "@/data/media";
import { checkImage, type ImageSpec } from "@/lib/imageSpecs";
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
  spec,
  uploader = uploadMedia,
  guide = true,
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
  /** Format conseillé de l'emplacement (cf. `lib/imageSpecs.ts`) : affiché sous le champ, contrôlé à l'import. */
  spec?: ImageSpec;
  /** Envoi du fichier ; l'administration par défaut (les contributeurs ont leur propre route). */
  uploader?: (file: File) => Promise<{ url: string }>;
  /** Lien vers le tableau des formats de l'administration : faux hors administration (page inaccessible). */
  guide?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // Lien dont l'aperçu a échoué (page web, lien expiré…) : message à la place de l'image cassée.
  const [broken, setBroken] = useState<string | null>(null);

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
      const { url } = await uploader(file);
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
      hint={`${hint} - JPG, PNG, WEBP ou GIF, ${MAX_UPLOAD_MB} Mo maximum.`}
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
          onLoad={(e) => {
            setBroken(null);
            if (spec) setWarnings(checkImage(spec, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight));
          }}
          onError={() => setBroken(value)}
          className={cn("mt-3 w-full border border-border", previewClassName ?? "aspect-[16/9] object-cover", broken === value && "hidden")}
        />
      )}
      {isImageUrl(value) && broken === value && (
        <p role="alert" className="mt-2 text-sm text-primary">
          Ce lien n’affiche pas d’image : c’est sans doute l’adresse d’une page, ou un lien expiré. Importe le fichier, ou colle l’adresse directe de
          l’image (clic droit sur l’image, « Copier l’adresse de l’image »).
        </p>
      )}
      {spec && (
        <div className="mt-3 space-y-1 border border-border bg-[var(--color-bg-2)] p-3 text-xs text-muted-foreground">
          <p>
            <b className="text-foreground">Format conseillé :</b> {spec.ratioLabel} · {spec.size} · {spec.format}
          </p>
          <p>
            <b className="text-foreground">Affichée :</b> {spec.where}
          </p>
          {spec.tip && <p>{spec.tip}</p>}
          <p>
            Viser moins de 500 Ko : le site charge plus vite, surtout sur mobile.
            {guide && (
              <>
                {" "}
                <Link to="/admin/visuels" target="_blank" className="underline">
                  Tableau de tous les formats
                </Link>
              </>
            )}
          </p>
          {isImageUrl(value) &&
            warnings.map((warning) => (
              <p key={warning} className="font-medium text-[var(--color-accent-red)]" role="status">
                {warning}
              </p>
            ))}
        </div>
      )}
    </Field>
  );
}
