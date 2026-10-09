import { useRef, useState } from "react";
import { Bold, Heading2, Italic, Link2, List, Quote } from "lucide-react";
import { inputClass } from "@/components/admin/Field";
import { RichText } from "@/components/news/RichText";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";

// --- Barre de mise en forme du texte (Markdown léger) -----------------------

type Format = "bold" | "italic" | "link" | "heading" | "list" | "quote";
const TOOLBAR: { key: Format; icon: typeof Bold }[] = [
  { key: "heading", icon: Heading2 },
  { key: "bold", icon: Bold },
  { key: "italic", icon: Italic },
  { key: "link", icon: Link2 },
  { key: "list", icon: List },
  { key: "quote", icon: Quote },
];

/** Libellés de l'éditeur : français par défaut (administration), traduits pour les contributeurs. */
export type MarkdownText = {
  write: string;
  preview: string;
  empty: string;
  mode: string;
  toolbar: string;
  hint: string;
  /** Raccourcis Markdown, dans la pastille d'aide à côté du libellé. */
  syntax: string;
  syntaxLabel: string;
  actions: Record<Format, string>;
  boldPlaceholder: string;
  italicPlaceholder: string;
  linkPlaceholder: string;
};

const FR_TEXT: MarkdownText = {
  write: "Écriture",
  preview: "Aperçu",
  empty: "Rien à afficher pour l’instant.",
  mode: "Mode d’édition",
  toolbar: "Mise en forme",
  hint: "Sépare les paragraphes par une ligne vide.",
  syntax: "Raccourcis : **gras**, *italique*, [lien](https://…), ## Titre, - liste, > citation, ![description](https://image).",
  syntaxLabel: "Aide : mise en forme",
  actions: {
    heading: "Titre de section",
    bold: "Gras",
    italic: "Italique",
    link: "Lien",
    list: "Liste",
    quote: "Citation",
  },
  boldPlaceholder: "texte en gras",
  italicPlaceholder: "texte en italique",
  linkPlaceholder: "texte du lien",
};

/** Applique la mise en forme à la sélection du champ ; renvoie le nouveau texte et la nouvelle sélection. */
function applyFormat(value: string, start: number, end: number, kind: Format, text: MarkdownText) {
  const selected = value.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string) => {
    const inner = selected || placeholder;
    return {
      text: value.slice(0, start) + before + inner + after + value.slice(end),
      from: start + before.length,
      to: start + before.length + inner.length,
    };
  };
  if (kind === "bold") return wrap("**", "**", text.boldPlaceholder);
  if (kind === "italic") return wrap("*", "*", text.italicPlaceholder);
  if (kind === "link") return wrap("[", "](https://)", text.linkPlaceholder);
  const prefix = { heading: "## ", list: "- ", quote: "> " }[kind];
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  return {
    text: value.slice(0, lineStart) + prefix + value.slice(lineStart),
    from: start + prefix.length,
    to: end + prefix.length,
  };
}

/**
 * Champ de texte long en Markdown léger : barre de mise en forme, onglets Écriture / Aperçu.
 * Partagé par l'éditeur d'actualités de l'administration et par celui des contributeurs.
 */
export function MarkdownEditor({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  rows = 16,
  text = FR_TEXT,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  rows?: number;
  text?: MarkdownText;
}) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const field = useRef<HTMLTextAreaElement>(null);

  const format = (kind: Format) => {
    const element = field.current;
    if (!element) return;
    const edited = applyFormat(value, element.selectionStart, element.selectionEnd, kind, text);
    const { from, to } = edited;
    onChange(edited.text);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(from, to);
    });
  };

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <label htmlFor={id} className="text-xs font-semibold uppercase tracking-[.1em]">
            {label}
          </label>
          <InfoTip label={text.syntaxLabel}>{text.syntax}</InfoTip>
        </span>
        <div className="flex h-8 rounded-md border border-border p-0.5" role="group" aria-label={text.mode}>
          {(["edit", "preview"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className="min-w-20 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
            >
              {key === "edit" ? text.write : text.preview}
            </button>
          ))}
        </div>
      </div>

      {tab === "edit" ? (
        <>
          <div className="flex gap-1 border border-b-0 border-border bg-surface p-1" role="toolbar" aria-label={text.toolbar}>
            {TOOLBAR.map(({ key, icon: Icon }) => (
              <Button key={key} type="button" variant="ghost" size="icon" className="size-8" aria-label={text.actions[key]} title={text.actions[key]} onClick={() => format(key)}>
                <Icon />
              </Button>
            ))}
          </div>
          <textarea
            id={id}
            ref={field}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={cn(inputClass, "rounded-t-none py-3 font-mono leading-relaxed")}
            {...(error ? { "aria-invalid": true, "aria-describedby": `${id}-message` } : {})}
          />
        </>
      ) : (
        <div className="min-h-48 border border-border p-5">
          {value.trim() ? <RichText source={value} /> : <p className="text-sm text-muted-foreground">{text.empty}</p>}
        </div>
      )}
      <p id={`${id}-message`} className={cn("mt-1.5 text-xs", error ? "text-primary" : "text-muted-foreground")}>
        {error ?? hint ?? text.hint}
      </p>
    </div>
  );
}
