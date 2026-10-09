import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Sparkles, Trash2, Trophy } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { ManualStandings, type ManualRow } from "@/components/admin/ManualStandings";
import { Button } from "@/components/ui/button";
import {
  adminGenerateBracket,
  adminPropagateBracket,
  FORMAT_LABEL,
  isTableFormat,
  STAGE_FORMATS,
  type BracketSide,
  type Match,
  type StageFormat,
} from "@/data/events";
import { cn } from "@/lib/utils";

/** Phase en cours de saisie (les champs facultatifs sont des chaînes, comme dans un formulaire). */
export type StageForm = { name: string; name_en: string; format: StageFormat; matches: Match[]; standings: ManualRow[] };

const FORMAT_HELP: Record<StageFormat, string> = {
  single_elimination: "Arbre classique : le perdant est éliminé. Effectif libre (les exempts sont placés pour toi).",
  double_elimination: "Winner bracket et loser bracket, puis grande finale. 4, 8, 16, 32 ou 64 participants exactement.",
  round_robin: "Chacun rencontre chacun dans sa poule ; le classement se calcule tout seul (3 points la victoire, 1 le nul).",
  league: "Toutes les équipes dans une seule poule, en match aller ou aller-retour ; classement calculé. Tu peux aussi saisir le classement final directement.",
};

const sameMatch = (a: Match, b: Match) =>
  a.bracket === b.bracket && a.group_name === b.group_name && a.round_no === b.round_no && a.match_no === b.match_no;

/** Un emplacement est calculé (jamais saisi) s'il est alimenté par un match précédent. */
const isFed = (format: StageFormat, match: Match) =>
  !isTableFormat(format) && !(match.bracket === "winners" && match.round_no === 1);

function roundTitle(format: StageFormat, matches: Match[], match: Match): string {
  if (format === "league") return `Journée ${match.round_no}`;
  if (format === "round_robin") return `Poule ${match.group_name} - ronde ${match.round_no}`;
  if (match.bracket === "final") return "Grande finale";
  if (match.bracket === "losers") return `Loser bracket - tour ${match.round_no}`;
  const total = Math.max(...matches.filter((m) => m.bracket === "winners").map((m) => m.round_no));
  const fromEnd = total - match.round_no;
  const name = ["Finale", "Demi-finales", "Quarts de finale"][fromEnd] ?? `Tour ${match.round_no}`;
  return format === "double_elimination" ? `Winner bracket - ${name}` : name;
}

/** Les matchs regroupés par ronde, dans l'ordre d'affichage. */
function groupedByRound(format: StageFormat, matches: Match[]) {
  const order: Record<BracketSide, number> = { winners: 0, losers: 1, final: 2, group: 3 };
  const sorted = [...matches].sort(
    (a, b) =>
      (a.group_name ?? "").localeCompare(b.group_name ?? "") ||
      order[a.bracket] - order[b.bracket] ||
      a.round_no - b.round_no ||
      a.match_no - b.match_no,
  );
  const groups: { title: string; matches: Match[] }[] = [];
  for (const match of sorted) {
    const title = roundTitle(format, matches, match);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.matches.push(match);
    else groups.push({ title, matches: [match] });
  }
  return groups;
}

function SideRow({
  match,
  side,
  fed,
  onChange,
}: {
  match: Match;
  side: "a" | "b";
  fed: boolean;
  onChange: (patch: Partial<Match>) => void;
}) {
  const name = side === "a" ? match.a_name : match.b_name;
  const score = side === "a" ? match.a_score : match.b_score;
  const bothNamed = Boolean(match.a_name && match.b_name);
  const decidedByScore = match.a_score !== null && match.b_score !== null && match.a_score !== match.b_score;
  const label = side === "a" ? "Équipe A" : "Équipe B";
  return (
    <div className={cn("flex items-center gap-1.5 px-2 py-1.5", match.winner === side && "border-l-2 border-primary")}>
      <input
        aria-label={label}
        value={name ?? ""}
        readOnly={fed}
        maxLength={80}
        placeholder={fed ? "Automatique" : "Nom"}
        onChange={(e) => onChange(side === "a" ? { a_name: e.target.value || null } : { b_name: e.target.value || null })}
        className={cn(inputClass, "h-8 min-w-0 flex-1 px-2", fed && "cursor-default border-transparent bg-transparent text-muted-foreground")}
      />
      <input
        aria-label={`Score ${label}`}
        type="number"
        inputMode="numeric"
        min={0}
        max={999}
        value={score ?? ""}
        onChange={(e) => {
          const value = e.target.value === "" ? null : Math.max(0, Math.min(999, Number(e.target.value)));
          // Toucher un score efface le vainqueur enregistré : il est redéduit des scores à la sauvegarde.
          onChange({ ...(side === "a" ? { a_score: value } : { b_score: value }), winner: null });
        }}
        className={cn(inputClass, "h-8 w-14 px-1 text-center tabular-nums")}
      />
      <button
        type="button"
        disabled={!bothNamed || decidedByScore}
        aria-pressed={match.winner === side}
        aria-label={`${label} qualifiée d’office (forfait)`}
        title="Vainqueur désigné à la main (forfait) : utile seulement sans score"
        onClick={() => onChange({ winner: match.winner === side ? null : side })}
        className="grid size-8 shrink-0 place-items-center rounded-sm text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-25 aria-pressed:text-primary"
      >
        <Trophy className="size-4" />
      </button>
    </div>
  );
}

function MatchEditorCard({
  format,
  match,
  onChange,
  onLeave,
}: {
  format: StageFormat;
  match: Match;
  onChange: (patch: Partial<Match>) => void;
  /** Le focus quitte la carte : c'est le moment de recalculer la suite du tableau. */
  onLeave: () => void;
}) {
  const fed = isFed(format, match);
  return (
    <div
      className="divide-y divide-border border border-border bg-surface"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onLeave();
      }}
    >
      <SideRow match={match} side="a" fed={fed} onChange={onChange} />
      {match.is_bye ? (
        <p className="px-3 py-2 text-sm italic text-muted-foreground">Exempt - qualifié d’office</p>
      ) : (
        <SideRow match={match} side="b" fed={fed} onChange={onChange} />
      )}
    </div>
  );
}

/**
 * Éditeur d'une phase : format, génération du squelette depuis la liste des participants, puis
 * saisie des noms du premier tour et des scores. Les emplacements alimentés par un match précédent
 * se remplissent tout seuls dès qu'on sort d'un match (recalcul par le serveur, sans enregistrer).
 */
export function StageEditor({
  stage,
  index,
  count,
  onChange,
  onRemove,
  onMove,
}: {
  stage: StageForm;
  index: number;
  count: number;
  onChange: (patch: Partial<StageForm>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const [participants, setParticipants] = useState("");
  const [groups, setGroups] = useState("2");
  const [legs, setLegs] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = participants.split("\n").map((line) => line.trim()).filter(Boolean);
  const hasWork = stage.matches.some((m) => m.a_score !== null || m.b_score !== null);

  const generate = async () => {
    if (hasWork && !window.confirm("Remplacer le tableau actuel ? Les scores déjà saisis seront perdus.")) return;
    setBusy(true);
    setError(null);
    try {
      onChange({ matches: await adminGenerateBracket({ format: stage.format, participants: names, groups: Number(groups) || 1, legs }) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "La génération a échoué.");
    } finally {
      setBusy(false);
    }
  };

  /*
    Recalcul automatique : dès qu'on sort d'un match (ou qu'on désigne un vainqueur), le serveur
    recalcule la suite du tableau - qualifiés, perdants qui « tombent » - sans enregistrer
    l'événement. Une réponse n'est appliquée que si rien n'a bougé entre-temps (sinon la
    prochaine sortie de champ relance un calcul sur les données à jour).
  */
  const latest = useRef({ matches: stage.matches, format: stage.format });
  latest.current = { matches: stage.matches, format: stage.format };
  const [computing, setComputing] = useState(false);

  const recompute = async (matches: Match[] = latest.current.matches) => {
    const { format } = latest.current;
    if (matches.length === 0) return;
    const sent = JSON.stringify(matches);
    setComputing(true);
    setError(null);
    try {
      const result = await adminPropagateBracket(format, matches);
      const unchanged = JSON.stringify(latest.current.matches) === sent;
      if (unchanged && JSON.stringify(result) !== sent) onChange({ matches: result });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Le calcul du tableau a échoué.");
    } finally {
      setComputing(false);
    }
  };

  const patchMatch = (target: Match, patch: Partial<Match>) => {
    const matches = stage.matches.map((m) => (sameMatch(m, target) ? { ...m, ...patch } : m));
    onChange({ matches });
    // Désigner un vainqueur (forfait) se répercute tout de suite ; les scores et noms, à la sortie du match.
    if ("winner" in patch && patch.winner !== null && !("a_score" in patch) && !("b_score" in patch)) void recompute(matches);
  };

  return (
    <section className="border border-border p-4 sm:p-5" aria-label={`Phase ${index + 1}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="font-display text-2xl">Phase {index + 1}</h3>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" aria-label="Monter la phase" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Descendre la phase" disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Supprimer la phase" onClick={onRemove}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field id={`stage-${index}-name`} label="Nom de la phase" counter={`${stage.name.length}/80`}>
          <input
            id={`stage-${index}-name`}
            value={stage.name}
            maxLength={80}
            placeholder="Playoffs, Phase de poules…"
            onChange={(e) => onChange({ name: e.target.value })}
            className={cn(inputClass, "h-10")}
          />
        </Field>
        <Field id={`stage-${index}-name-en`} label="Nom en anglais" hint="Facultatif.">
          <input
            id={`stage-${index}-name-en`}
            value={stage.name_en}
            maxLength={80}
            onChange={(e) => onChange({ name_en: e.target.value })}
            className={cn(inputClass, "h-10")}
          />
        </Field>
      </div>

      <fieldset className="mt-4">
        <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Format</legend>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {STAGE_FORMATS.map((format) => (
            <button
              key={format}
              type="button"
              aria-pressed={stage.format === format}
              onClick={() => stage.format !== format && onChange({ format, matches: [], standings: [] })}
              className="border border-border px-3 py-2 text-left text-sm font-medium transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-secondary"
            >
              {FORMAT_LABEL[format]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {FORMAT_HELP[stage.format]} Changer de format vide le tableau.
        </p>
      </fieldset>

      <div className="mt-5 border border-dashed border-border p-4">
        <h4 className="text-xs font-semibold uppercase tracking-[.1em]">Générer le tableau</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Un participant par ligne, de la tête de série n° 1 à la dernière (la n° 1 affronte la plus faible).
        </p>
        <textarea
          aria-label="Participants"
          rows={5}
          value={participants}
          onChange={(e) => setParticipants(e.target.value)}
          placeholder={"Cercle Nova\nKaelis\nMireva\nSolenne"}
          className={cn(inputClass, "mt-3 py-2")}
        />
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {stage.format === "round_robin" && (
            <Field id={`stage-${index}-groups`} label="Nombre de poules">
              <input
                id={`stage-${index}-groups`}
                type="number"
                min={1}
                max={16}
                value={groups}
                onChange={(e) => setGroups(e.target.value)}
                className={cn(inputClass, "h-10 w-28")}
              />
            </Field>
          )}
          {isTableFormat(stage.format) && (
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Rencontres</legend>
              <div className="flex gap-1.5">
                {([1, 2] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={legs === value}
                    onClick={() => setLegs(value)}
                    className="h-10 border border-border px-3 text-sm font-medium transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-secondary"
                  >
                    {value === 1 ? "Aller" : "Aller-retour"}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <Button type="button" variant="outline" disabled={busy || names.length < 2} onClick={generate}>
            <Sparkles />
            {busy ? "Génération…" : `Générer (${names.length} participant${names.length > 1 ? "s" : ""})`}
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-primary">
            {error}
          </p>
        )}
      </div>

      {isTableFormat(stage.format) && (
        <ManualStandings index={index} format={stage.format} rows={stage.standings} onChange={(standings) => onChange({ standings })} />
      )}

      {stage.matches.length > 0 && (
        <div className="mt-6 space-y-6">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Saisis les scores : dès que tu sors d’un match, le vainqueur avance tout seul au tour suivant. Les emplacements
            en gris sont calculés. Le trophée désigne un vainqueur sans score (forfait).
            {computing && <span className="ml-2 font-medium text-foreground">Calcul du tableau…</span>}
          </p>
          {groupedByRound(stage.format, stage.matches).map((group) => (
            <div key={group.title}>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-[.1em]">{group.title}</h4>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {group.matches.map((match) => (
                  <MatchEditorCard
                    key={`${match.bracket}-${match.group_name}-${match.round_no}-${match.match_no}`}
                    format={stage.format}
                    match={match}
                    onChange={(patch) => patchMatch(match, patch)}
                    onLeave={() => void recompute()}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
