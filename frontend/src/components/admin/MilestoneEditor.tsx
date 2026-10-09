import { Plus, Trash2 } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { MILESTONE_KINDS, MILESTONE_KIND_LABEL, type MilestoneAdmin, type MilestoneInput, type MilestoneKind } from "@/data/teams";
import { cn } from "@/lib/utils";

/*
  Chronologie d'une équipe, saisie avec l'équipe (un seul enregistrement, comme
  les phases d'un événement). Un jalon « Résultat » avec une place alimente en
  plus le palmarès de la fiche : il n'y a jamais deux saisies pour la même
  information.

  Rien n'est à ordonner à la main : la frise se range par date, la plus récente
  en haut.
*/

/** Jalon en cours de saisie (tout est du texte, comme dans un formulaire). */
export type MilestoneForm = {
  kind: MilestoneKind;
  happened_on: string;
  title: string;
  title_en: string;
  detail: string;
  detail_en: string;
  competition: string;
  place: string;
  place_to: string;
  url: string;
  is_visible: boolean;
};

export const LIMITS = { title: 160, detail: 500, competition: 120 };

const orNull = (value: string) => value.trim() || null;
const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value.trim()));

export const blankMilestone = (): MilestoneForm => ({
  kind: "result",
  happened_on: new Date().toISOString().slice(0, 10),
  title: "",
  title_en: "",
  detail: "",
  detail_en: "",
  competition: "",
  place: "",
  place_to: "",
  url: "",
  is_visible: true,
});

export const fromMilestone = (milestone: MilestoneAdmin): MilestoneForm => ({
  kind: (MILESTONE_KINDS as readonly string[]).includes(milestone.kind) ? (milestone.kind as MilestoneKind) : "other",
  happened_on: milestone.happened_on,
  title: milestone.title,
  title_en: milestone.title_en ?? "",
  detail: milestone.detail ?? "",
  detail_en: milestone.detail_en ?? "",
  competition: milestone.competition ?? "",
  place: milestone.place === null ? "" : String(milestone.place),
  place_to: milestone.place_to === null ? "" : String(milestone.place_to),
  url: milestone.url ?? "",
  is_visible: milestone.is_visible,
});

export const toMilestoneInput = (milestone: MilestoneForm): MilestoneInput => ({
  kind: milestone.kind,
  happened_on: milestone.happened_on,
  title: milestone.title.trim(),
  title_en: orNull(milestone.title_en),
  detail: orNull(milestone.detail),
  detail_en: orNull(milestone.detail_en),
  competition: orNull(milestone.competition),
  place: numberOrNull(milestone.place),
  place_to: numberOrNull(milestone.place_to),
  url: orNull(milestone.url),
  // L'ordre vient de la date ; `sort_order` ne sert qu'à départager deux jalons du même jour.
  sort_order: 0,
  is_visible: milestone.is_visible,
});

/** Contrôles avant envoi (le backend revalide tout) : message par jalon, ou rien. */
export function validateMilestones(milestones: MilestoneForm[]): string | null {
  for (const [index, milestone] of milestones.entries()) {
    const position = `Jalon ${index + 1}`;
    if (!milestone.title.trim()) return `${position} : le titre est obligatoire.`;
    if (!milestone.happened_on) return `${position} : la date est obligatoire.`;
    const place = numberOrNull(milestone.place);
    const placeTo = numberOrNull(milestone.place_to);
    if (place !== null && (!Number.isInteger(place) || place < 1)) return `${position} : la place doit être un entier positif.`;
    if (placeTo !== null && place === null) return `${position} : une plage de places demande une place de départ.`;
    if (placeTo !== null && place !== null && placeTo < place) return `${position} : la plage de places est à l’envers.`;
  }
  return null;
}

function MilestoneCard({
  milestone,
  index,
  lang,
  onChange,
  onRemove,
}: {
  milestone: MilestoneForm;
  index: number;
  lang: "fr" | "en";
  onChange: (patch: Partial<MilestoneForm>) => void;
  onRemove: () => void;
}) {
  const key = (name: string) => `milestone-${index}-${name}`;
  const isResult = milestone.kind === "result";
  const titleValue = lang === "fr" ? milestone.title : milestone.title_en;
  const detailValue = lang === "fr" ? milestone.detail : milestone.detail_en;

  return (
    <li className={cn("border border-border p-4", !milestone.is_visible && "opacity-70")}>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={key("date")} label="Date" required className="w-40">
          <input
            id={key("date")}
            type="date"
            value={milestone.happened_on}
            onChange={(e) => onChange({ happened_on: e.target.value })}
            className={cn(inputClass, "h-10")}
          />
        </Field>
        <Field id={key("kind")} label="Nature" className="w-48">
          <select
            id={key("kind")}
            value={milestone.kind}
            onChange={(e) => onChange({ kind: e.target.value as MilestoneKind })}
            className={cn(inputClass, "h-10")}
          >
            {MILESTONE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {MILESTONE_KIND_LABEL[kind]}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex h-10 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={milestone.is_visible}
            onChange={(e) => onChange({ is_visible: e.target.checked })}
            className="size-4 accent-[var(--primary)]"
          />
          Visible
        </label>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label={`Supprimer le jalon ${index + 1}`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>

      <Field
        id={key("title")}
        label={lang === "fr" ? "Titre" : "Titre (EN)"}
        required={lang === "fr"}
        hint={lang === "en" ? "Sans version anglaise, le titre français est affiché." : undefined}
        counter={`${titleValue.length}/${LIMITS.title}`}
        className="mt-4"
      >
        <input
          id={key("title")}
          value={titleValue}
          maxLength={LIMITS.title}
          placeholder={lang === "fr" ? "Vainqueur de la Coupe de France" : "French Cup winner"}
          onChange={(e) => onChange(lang === "fr" ? { title: e.target.value } : { title_en: e.target.value })}
          className={cn(inputClass, "h-10")}
        />
      </Field>

      {isResult && (
        <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]">
          <Field id={key("competition")} label="Compétition">
            <input
              id={key("competition")}
              value={milestone.competition}
              maxLength={LIMITS.competition}
              placeholder="Coupe de France 2026"
              onChange={(e) => onChange({ competition: e.target.value })}
              className={cn(inputClass, "h-10")}
            />
          </Field>
          <Field
            id={key("place")}
            label="Place"
            hint="1, 2, 3…"
            tip="Une place renseignée ajoute aussi ce résultat au palmarès de l’équipe, en plus de la chronologie. Pas besoin de le saisir deux fois."
          >
            <input
              id={key("place")}
              inputMode="numeric"
              value={milestone.place}
              onChange={(e) => onChange({ place: e.target.value })}
              className={cn(inputClass, "h-10")}
            />
          </Field>
          <Field id={key("place_to")} label="à" hint="Plage (5 à 8).">
            <input
              id={key("place_to")}
              inputMode="numeric"
              value={milestone.place_to}
              onChange={(e) => onChange({ place_to: e.target.value })}
              className={cn(inputClass, "h-10")}
            />
          </Field>
        </div>
      )}

      <Field
        id={key("detail")}
        label={lang === "fr" ? "Détail" : "Détail (EN)"}
        hint="Une ou deux phrases."
        counter={`${detailValue.length}/${LIMITS.detail}`}
        className="mt-4"
      >
        <textarea
          id={key("detail")}
          rows={2}
          value={detailValue}
          maxLength={LIMITS.detail}
          onChange={(e) => onChange(lang === "fr" ? { detail: e.target.value } : { detail_en: e.target.value })}
          className={cn(inputClass, "py-2")}
        />
      </Field>

      <Field id={key("url")} label="Lien" hint="Article, VOD, bracket…" className="mt-4">
        <input
          id={key("url")}
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={milestone.url}
          onChange={(e) => onChange({ url: e.target.value })}
          className={cn(inputClass, "h-10")}
        />
      </Field>
    </li>
  );
}

export function MilestoneEditor({
  milestones,
  lang,
  onChange,
}: {
  milestones: MilestoneForm[];
  lang: "fr" | "en";
  onChange: (milestones: MilestoneForm[]) => void;
}) {
  const patch = (index: number, changes: Partial<MilestoneForm>) =>
    onChange(milestones.map((milestone, position) => (position === index ? { ...milestone, ...changes } : milestone)));

  return (
    <div>
      <p className="text-sm text-muted-foreground">
        Création, mouvement de roster, résultat, annonce. Un jalon « Résultat » avec une place rejoint aussi le palmarès.
      </p>

      {milestones.length === 0 ? (
        <p className="mt-4 border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Aucun jalon pour l’instant.
        </p>
      ) : (
        <ul className="mt-4 space-y-4">
          {milestones.map((milestone, index) => (
            <MilestoneCard
              key={index}
              milestone={milestone}
              index={index}
              lang={lang}
              onChange={(changes) => patch(index, changes)}
              onRemove={() => onChange(milestones.filter((_, position) => position !== index))}
            />
          ))}
        </ul>
      )}

      <Button type="button" variant="outline" className="mt-4" onClick={() => onChange([...milestones, blankMilestone()])}>
        <Plus />
        Ajouter un jalon
      </Button>
    </div>
  );
}
