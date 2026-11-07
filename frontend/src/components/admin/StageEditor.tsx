import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2, Trophy } from "lucide-react";
import { Field, inputClass } from "@/components/admin/Field";
import { ROSTER_LIST_ID } from "@/components/admin/EventTeams";
import { ManualStandings, type ManualRow } from "@/components/admin/ManualStandings";
import { PointsEditor, type PointsForm } from "@/components/admin/PointsEditor";
import { Button } from "@/components/ui/button";
import {
  adminGenerateBracket,
  adminPropagateBracket,
  BEST_OF_VALUES,
  FORMAT_LABEL,
  isTableFormat,
  isUndecidedForfeit,
  LEAGUE_GROUP,
  MAX_MATCH_POINTS,
  POINTS_PER_WIN,
  STAGE_FORMATS,
  type BestOf,
  type BracketSide,
  type Match,
  type MatchStatus,
  type StageFormat,
} from "@/data/events";
import { toLocalInput } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Phase en cours de saisie (les champs facultatifs sont des chaînes, comme dans un formulaire). */
export type StageForm = {
  name: string;
  name_en: string;
  format: StageFormat;
  matches: Match[];
  standings: ManualRow[];
  /** Points ajustés à la main (vide : points calculés). */
  points: PointsForm[];
  /** Format libre : position du championnat dont il alimente le classement (null : classement propre). */
  counts_toward: number | null;
};

/** Championnat de l'événement qu'une phase en format libre peut alimenter. */
export type LeagueTarget = { index: number; label: string };

const FORMAT_HELP: Record<StageFormat, string> = {
  single_elimination: "Arbre classique : le perdant est éliminé. Effectif libre (les exempts sont placés pour toi).",
  double_elimination: "Winner bracket et loser bracket, puis grande finale. 4, 8, 16, 32 ou 64 participants exactement.",
  round_robin: "Chacun rencontre chacun dans sa poule ; le classement se calcule tout seul (victoires et défaites).",
  league: "Toutes les équipes dans une seule poule, en match aller ou aller-retour ; classement calculé. Tu peux aussi saisir le classement final directement.",
  free: "Tu ajoutes toi-même les matchs, journée par journée (rencontres choisies, éliminatoires…). Chaque match rapporte 1 point au vainqueur et 0 au perdant, modifiables match par match. Les résultats peuvent compter pour le classement d’un championnat de l’événement (phase retour particulière).",
};

/** Date saisie (heure locale) -> ISO avec fuseau, écrite comme le serveur la renvoie (pas de millisecondes). */
const toIso = (local: string) => new Date(local).toISOString().replace(".000Z", "Z");

const STATUS_LABEL: Record<MatchStatus, string> = { postponed: "Reporté", forfeit: "Forfait" };

const sameMatch = (a: Match, b: Match) =>
  a.bracket === b.bracket && a.group_name === b.group_name && a.round_no === b.round_no && a.match_no === b.match_no;

/** Un emplacement est calculé (jamais saisi) s'il est alimenté par un match précédent. */
const isFed = (format: StageFormat, match: Match) =>
  !isTableFormat(format) && format !== "free" && !(match.bracket === "winners" && match.round_no === 1);

function roundTitle(format: StageFormat, matches: Match[], match: Match): string {
  if (format === "league") return `Journée ${match.round_no}`;
  if (format === "free") return `Journée ${match.round_no}`;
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
  const groups: { title: string; round: number; matches: Match[] }[] = [];
  for (const match of sorted) {
    const title = roundTitle(format, matches, match);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.matches.push(match);
    else groups.push({ title, round: match.round_no, matches: [match] });
  }
  return groups;
}

/** Match vide d'un format libre, à la suite de ceux de sa journée (`startsAt` : sa date, s'il en a une). */
function newFreeMatch(matches: Match[], round: number, bestOf: BestOf | "", startsAt: string | null = null): Match {
  const used = matches.filter((m) => m.round_no === round).map((m) => m.match_no);
  return {
    bracket: "group",
    group_name: LEAGUE_GROUP,
    round_no: round,
    match_no: Math.max(0, ...used) + 1,
    a_name: null,
    b_name: null,
    a_score: null,
    b_score: null,
    winner: null,
    is_bye: false,
    starts_at: startsAt,
    best_of: bestOf || null,
    status: null,
    win_points: null,
    loss_points: null,
  };
}

/** Jour calendaire local d'un match (« 2026-11-14 »), vide sans date. */
const dayOf = (match: Match) => (match.starts_at ? toLocalInput(match.starts_at).slice(0, 10) : "");

/** Une journée contient des matchs datés de plusieurs jours (une ancienne « semaine » samedi + dimanche, par exemple). */
const spansSeveralDays = (matches: Match[]) =>
  [...new Set(matches.map((m) => m.round_no))].some(
    (round) => new Set(matches.filter((m) => m.round_no === round && m.starts_at).map(dayOf)).size > 1,
  );

/**
 * Une journée par jour : les matchs datés sont renumérotés dans l'ordre de leurs dates, une journée par jour calendaire
 * (samedi = journée 1, dimanche = journée 2…) ; ceux sans date forment une dernière journée. Scores, horaires et points
 * sont conservés, seuls les numéros de journée et de match changent.
 */
function oneRoundPerDay(matches: Match[]): Match[] {
  const sorted = [...matches].sort(
    (a, b) =>
      Number(a.starts_at === null) - Number(b.starts_at === null) ||
      (a.starts_at ?? "").localeCompare(b.starts_at ?? "") ||
      a.round_no - b.round_no ||
      a.match_no - b.match_no,
  );
  const days = [...new Set(sorted.map(dayOf))];
  const numbers = new Map<number, number>();
  return sorted.map((match) => {
    const round = days.indexOf(dayOf(match)) + 1;
    const number = (numbers.get(round) ?? 0) + 1;
    numbers.set(round, number);
    return { ...match, round_no: round, match_no: number };
  });
}

/** Décale une date ISO (minutes et jours), écrite comme le serveur la renvoie. */
const shifted = (iso: string, { minutes = 0, days = 0 }: { minutes?: number; days?: number }) => {
  const at = new Date(iso);
  at.setDate(at.getDate() + days);
  at.setMinutes(at.getMinutes() + minutes);
  return toIso(toLocalInput(at));
};

/** Écart par défaut entre deux matchs d'une même journée (format libre), en minutes. */
const FREE_MATCH_GAP_MINUTES = 60;

/** Points saisis (chaîne vide : valeur par défaut). */
const pointsValue = (value: string) =>
  value === "" ? null : Math.max(-MAX_MATCH_POINTS, Math.min(MAX_MATCH_POINTS, Math.round(Number(value)) || 0));

/** Format libre : journée du match, points du vainqueur et du perdant, suppression. */
function FreeMatchFields({
  match,
  rounds,
  onChange,
  onMoveRound,
  onRemove,
}: {
  match: Match;
  /** Nombre de journées proposées (celles qui existent, plus la suivante). */
  rounds: number;
  onChange: (patch: Partial<Match>) => void;
  onMoveRound: (round: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-1.5 px-2 py-1.5">
      <label className="text-[10px] uppercase text-muted-foreground">
        Journée
        <select
          value={match.round_no}
          onChange={(e) => onMoveRound(Number(e.target.value))}
          className={cn(inputClass, "mt-0.5 h-8 px-1.5 text-xs normal-case")}
        >
          {Array.from({ length: rounds }, (_, i) => i + 1).map((round) => (
            <option key={round} value={round}>
              {round}
            </option>
          ))}
        </select>
      </label>
      <label className="text-[10px] uppercase text-muted-foreground" title={`Points du vainqueur au classement (vide : ${POINTS_PER_WIN})`}>
        Pts vainq.
        <input
          type="number"
          inputMode="numeric"
          min={-MAX_MATCH_POINTS}
          max={MAX_MATCH_POINTS}
          value={match.win_points ?? ""}
          placeholder={String(POINTS_PER_WIN)}
          onChange={(e) => onChange({ win_points: pointsValue(e.target.value) })}
          className={cn(inputClass, "mt-0.5 h-8 px-1.5 text-center text-xs tabular-nums", match.win_points != null && "border-primary/60")}
        />
      </label>
      <label className="text-[10px] uppercase text-muted-foreground" title="Points du perdant au classement (vide : 0)">
        Pts perd.
        <input
          type="number"
          inputMode="numeric"
          min={-MAX_MATCH_POINTS}
          max={MAX_MATCH_POINTS}
          value={match.loss_points ?? ""}
          placeholder="0"
          onChange={(e) => onChange({ loss_points: pointsValue(e.target.value) })}
          className={cn(inputClass, "mt-0.5 h-8 px-1.5 text-center text-xs tabular-nums", match.loss_points != null && "border-primary/60")}
        />
      </label>
      <Button type="button" variant="ghost" size="icon" aria-label="Supprimer le match" onClick={onRemove}>
        <Trash2 />
      </Button>
    </div>
  );
}

function SideRow({
  match,
  side,
  fed,
  roster,
  onChange,
}: {
  match: Match;
  side: "a" | "b";
  fed: boolean;
  /** Équipes inscrites (minuscules) : un nom qui n'en fait pas partie est signalé (faute de frappe probable). */
  roster: Set<string>;
  onChange: (patch: Partial<Match>) => void;
}) {
  const name = side === "a" ? match.a_name : match.b_name;
  const score = side === "a" ? match.a_score : match.b_score;
  const bothNamed = Boolean(match.a_name && match.b_name);
  const decidedByScore = match.a_score !== null && match.b_score !== null && match.a_score !== match.b_score;
  const label = side === "a" ? "Équipe A" : "Équipe B";
  const unknown = !fed && roster.size > 0 && Boolean(name) && !roster.has((name ?? "").trim().toLowerCase());
  return (
    <div className={cn("flex items-center gap-1.5 px-2 py-1.5", match.winner === side && "border-l-2 border-primary")}>
      <input
        aria-label={label}
        list={fed ? undefined : ROSTER_LIST_ID}
        aria-invalid={unknown || undefined}
        title={unknown ? "Cette équipe n’est pas dans la liste des équipes inscrites : vérifie l’orthographe." : undefined}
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
        onClick={() => {
          const designate = match.winner !== side;
          // Un vainqueur désigné sans score est un forfait : le planning l'affiche comme tel.
          onChange({ winner: designate ? side : null, status: designate ? "forfeit" : match.status === "forfeit" ? null : match.status });
        }}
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
  roster,
  onChange,
  onLeave,
  children,
}: {
  format: StageFormat;
  match: Match;
  roster: Set<string>;
  onChange: (patch: Partial<Match>) => void;
  /** Le focus quitte la carte : c'est le moment de recalculer la suite du tableau. */
  onLeave: () => void;
  /** Champs propres au format (format libre : journée, points, suppression). */
  children?: ReactNode;
}) {
  const fed = isFed(format, match);
  return (
    <div
      className="divide-y divide-border border border-border bg-surface"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onLeave();
      }}
    >
      <SideRow match={match} side="a" fed={fed} roster={roster} onChange={onChange} />
      {match.is_bye ? (
        <p className="px-3 py-2 text-sm italic text-muted-foreground">Exempt - qualifié d’office</p>
      ) : (
        <>
          <SideRow match={match} side="b" fed={fed} roster={roster} onChange={onChange} />
          <div className="grid grid-cols-2 gap-1.5 px-2 py-1.5">
            <input
              aria-label="Date et heure du match"
              type="datetime-local"
              value={match.starts_at ? toLocalInput(match.starts_at) : ""}
              onChange={(e) => onChange({ starts_at: e.target.value ? toIso(e.target.value) : null })}
              className={cn(inputClass, "col-span-2 h-8 px-2 text-xs")}
            />
            <select
              aria-label="Format de la rencontre"
              value={match.best_of ?? ""}
              onChange={(e) => onChange({ best_of: e.target.value ? (Number(e.target.value) as BestOf) : null })}
              className={cn(inputClass, "h-8 px-1.5 text-xs")}
            >
              <option value="">Format</option>
              {BEST_OF_VALUES.map((value) => (
                <option key={value} value={value}>
                  BO{value}
                </option>
              ))}
            </select>
            <select
              aria-label="Statut du match"
              value={match.status ?? ""}
              onChange={(e) => onChange({ status: (e.target.value || null) as MatchStatus | null })}
              className={cn(inputClass, "h-8 px-1.5 text-xs")}
            >
              <option value="">Normal</option>
              {(Object.keys(STATUS_LABEL) as MatchStatus[]).map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABEL[status]}
                </option>
              ))}
            </select>
            {isUndecidedForfeit(match) && (
              <p role="status" className="col-span-2 text-xs text-primary">
                Forfait : désigne le vainqueur avec le trophée.
              </p>
            )}
          </div>
          {children}
        </>
      )}
    </div>
  );
}

/**
 * Planifie toute une journée d'un coup : le premier match, l'écart entre deux matchs et, si la journée
 * s'étale sur plusieurs jours (vendredi, samedi, dimanche), le nombre de matchs par jour. Les horaires
 * restent modifiables un à un ensuite.
 */
function RoundPlanner({
  matches,
  bestOf,
  onBestOfChange,
  onApply,
}: {
  matches: Match[];
  /** Format global de la compétition, retenu d'une journée à l'autre ; vide : les formats des matchs ne changent pas. */
  bestOf: BestOf | "";
  onBestOfChange: (bestOf: BestOf | "") => void;
  /** `starts` : un horaire par match (null : horaire vidé) ; `undefined` : horaires inchangés. */
  onApply: (starts: (string | null)[] | undefined, bestOf: BestOf | "") => void;
}) {
  const uid = useId();
  const [first, setFirst] = useState("");
  const [perDay, setPerDay] = useState("");
  const [gap, setGap] = useState("60");
  const playable = matches.filter((m) => !m.is_bye);
  const apply = () => {
    const base = new Date(first);
    if (Number.isNaN(base.getTime())) return onApply(undefined, bestOf);
    const per = Math.max(1, Math.round(Number(perDay)) || playable.length);
    const step = Math.max(0, Math.round(Number(gap)) || 0);
    let index = 0;
    onApply(
      matches.map((m) => {
        if (m.is_bye) return null;
        const at = new Date(base);
        at.setDate(at.getDate() + Math.floor(index / per));
        at.setMinutes(at.getMinutes() + (index % per) * step);
        index += 1;
        return toIso(toLocalInput(at));
      }),
      bestOf,
    );
  };
  return (
    <details className="mb-3 border border-dashed border-border p-3 text-sm">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[.1em]">Planifier cette journée</summary>
      <p className="mt-2 text-xs text-muted-foreground">
        Donne l’heure du premier match : les suivants s’enchaînent avec l’écart choisi. Avec « matchs par jour », la
        journée passe au lendemain (même heure) après ce nombre de matchs. Le format s’applique à tous les matchs de la
        journée (et reste choisi pour les suivantes) ; chaque match peut ensuite être modifié seul.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field id={`${uid}-first`} label="Premier match">
          <input id={`${uid}-first`} type="datetime-local" value={first} onChange={(e) => setFirst(e.target.value)} className={cn(inputClass, "h-9 text-xs")} />
        </Field>
        <Field id={`${uid}-gap`} label="Écart (min)">
          <input id={`${uid}-gap`} type="number" min={0} max={600} value={gap} onChange={(e) => setGap(e.target.value)} className={cn(inputClass, "h-9 w-24 text-xs")} />
        </Field>
        <Field id={`${uid}-per`} label="Matchs par jour">
          <input id={`${uid}-per`} type="number" min={1} max={99} placeholder="Tous" value={perDay} onChange={(e) => setPerDay(e.target.value)} className={cn(inputClass, "h-9 w-24 text-xs")} />
        </Field>
        <Field id={`${uid}-bo`} label="Format (BO)">
          <select
            id={`${uid}-bo`}
            value={bestOf}
            onChange={(e) => onBestOfChange(e.target.value ? (Number(e.target.value) as BestOf) : "")}
            className={cn(inputClass, "h-9 w-28 text-xs")}
          >
            <option value="">Inchangé</option>
            {BEST_OF_VALUES.map((value) => (
              <option key={value} value={value}>
                BO{value}
              </option>
            ))}
          </select>
        </Field>
        <Button type="button" variant="outline" size="sm" disabled={!first && !bestOf} onClick={apply}>
          Appliquer
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onApply(matches.map(() => null), "")}>
          Effacer les horaires
        </Button>
      </div>
    </details>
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
  roster,
  leagues,
  linkedMatches,
  onChange,
  onRemove,
  onMove,
}: {
  stage: StageForm;
  index: number;
  count: number;
  /** Équipes inscrites à la compétition, dans l'ordre des têtes de série. */
  roster: string[];
  /** Championnats placés avant cette phase, qu'un format libre peut alimenter. */
  leagues: LeagueTarget[];
  /** Championnat : matchs des phases en format libre qui comptent pour son classement. */
  linkedMatches: Match[];
  onChange: (patch: Partial<StageForm>) => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}) {
  const [participants, setParticipants] = useState("");
  const [plannedBestOf, setPlannedBestOf] = useState<BestOf | "">("");
  const rosterSet = new Set(roster.map((name) => name.trim().toLowerCase()));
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
    if (matches.length === 0 || matches.some(isUndecidedForfeit)) return;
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

  const free = stage.format === "free";
  const rounds = Math.max(0, ...stage.matches.map((m) => m.round_no));
  const addMatch = (round: number, startsAt: string | null = null) =>
    onChange({ matches: [...stage.matches, newFreeMatch(stage.matches, round, plannedBestOf, startsAt)] });
  /** Un match de plus dans la journée : une heure après son dernier match (sans date si elle n'en a pas). */
  const addToRound = (round: Match[], number: number) => {
    const last = round.map((m) => m.starts_at).filter((at): at is string => at !== null).sort().pop();
    addMatch(number, last ? shifted(last, { minutes: FREE_MATCH_GAP_MINUTES }) : null);
  };
  const splitByDay = () => {
    if (window.confirm("Ranger les matchs en une journée par jour (samedi = journée 1, dimanche = journée 2…) ? Scores, horaires et points sont conservés."))
      onChange({ matches: oneRoundPerDay(stage.matches) });
  };
  const removeMatch = (target: Match) => onChange({ matches: stage.matches.filter((m) => !sameMatch(m, target)) });
  /** Change la journée d'un match : il prend la dernière place de sa nouvelle journée. */
  const moveToRound = (target: Match, round: number) => {
    const others = stage.matches.filter((m) => !sameMatch(m, target));
    const placed = { ...target, round_no: round, match_no: newFreeMatch(others, round, "").match_no };
    onChange({ matches: stage.matches.map((m) => (sameMatch(m, target) ? placed : m)) });
  };

  /** Pose horaires et format d'une journée d'un coup (même ordre que ses matchs). */
  const planRound = (round: Match[], starts: (string | null)[] | undefined, bestOf: BestOf | "") =>
    onChange({
      matches: stage.matches.map((m) => {
        const at = round.findIndex((candidate) => sameMatch(candidate, m));
        if (at === -1 || m.is_bye) return m;
        return {
          ...m,
          ...(starts ? { starts_at: starts[at] } : {}),
          ...(bestOf ? { best_of: bestOf } : {}),
        };
      }),
    });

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
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
          {STAGE_FORMATS.map((format) => (
            <button
              key={format}
              type="button"
              aria-pressed={stage.format === format}
              onClick={() =>
                stage.format !== format &&
                onChange({
                  format,
                  matches: [],
                  standings: [],
                  points: [],
                  // Un format libre compte d'emblée pour le dernier championnat placé avant lui.
                  counts_toward: format === "free" ? (leagues[leagues.length - 1]?.index ?? null) : null,
                })
              }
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

      {free && (
        <div className="mt-5 border border-dashed border-border p-4">
          <Field
            id={`stage-${index}-counts`}
            label="Classement"
            hint={
              leagues.length === 0
                ? "Aucun championnat avant cette phase : le classement est propre à la phase. Place un championnat au-dessus pour que ces matchs y comptent."
                : "Les résultats de ces matchs (victoires, défaites et points) s’ajoutent au classement du championnat choisi, qui s’affiche aussi sur cette phase."
            }
          >
            <select
              id={`stage-${index}-counts`}
              value={stage.counts_toward ?? ""}
              onChange={(e) => onChange({ counts_toward: e.target.value === "" ? null : Number(e.target.value) })}
              className={cn(inputClass, "h-10")}
            >
              <option value="">Classement propre à cette phase</option>
              {leagues.map((league) => (
                <option key={league.index} value={league.index}>
                  Compte pour : {league.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => addMatch(rounds + 1)}>
              <Plus />
              Ajouter la journée {rounds + 1}
            </Button>
            <p className="text-xs text-muted-foreground">
              Chaque journée s’affiche « {stage.name.trim() || "Phase"} · Journée n » au planning, comme en championnat ; ajoute
              ensuite ses matchs un par un.
            </p>
          </div>
          {spansSeveralDays(stage.matches) && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button type="button" variant="ghost" size="sm" onClick={splitByDay}>
                Une journée par jour
              </Button>
              <p className="text-xs text-muted-foreground">
                Une journée contient des matchs de plusieurs jours : ce bouton les répartit en une journée par jour, d’après
                leurs dates. Laisse tel quel si une journée s’étale volontairement sur plusieurs jours.
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-primary">
              {error}
            </p>
          )}
        </div>
      )}

      {!free && (
      <div className="mt-5 border border-dashed border-border p-4">
        <h4 className="text-xs font-semibold uppercase tracking-[.1em]">Générer le tableau</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Un participant par ligne, de la tête de série n° 1 à la dernière (la n° 1 affronte la plus faible).
        </p>
        {roster.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setParticipants(roster.join("\n"))}>
              Utiliser les équipes inscrites ({roster.length})
            </Button>
            <p className="text-xs text-muted-foreground">Reprend la liste « Équipes inscrites » ci-dessus, dans son ordre.</p>
          </div>
        )}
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
      )}

      {isTableFormat(stage.format) && (
        <ManualStandings index={index} format={stage.format} rows={stage.standings} onChange={(standings) => onChange({ standings })} />
      )}

      {isTableFormat(stage.format) && (
        <PointsEditor
          matches={[...stage.matches, ...linkedMatches]}
          linked={linkedMatches.length > 0}
          standings={stage.standings}
          rows={stage.points}
          onChange={(points) => onChange({ points })}
        />
      )}

      {stage.matches.length > 0 && (
        <div className="mt-6 space-y-6">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {free
              ? "Choisis les deux équipes de chaque match et saisis le score une fois joué. Le trophée désigne un vainqueur sans score (forfait). Un match apparaît au planning public dès qu’il a une date ; des points vides valent 1 pour le vainqueur et 0 pour le perdant."
              : "Saisis les scores : dès que tu sors d’un match, le vainqueur avance tout seul au tour suivant. Les emplacements en gris sont calculés. Le trophée désigne un vainqueur sans score (forfait)."}{" "}
            La date et le format (BO) alimentent le planning public ; « Reporté » sort le match du calendrier jusqu’à sa nouvelle date.
            {computing && <span className="ml-2 font-medium text-foreground">Calcul du tableau…</span>}
          </p>
          {groupedByRound(stage.format, stage.matches).map((group) => (
            <div key={group.title}>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-[.1em]">{group.title}</h4>
              <RoundPlanner
                matches={group.matches}
                bestOf={plannedBestOf}
                onBestOfChange={setPlannedBestOf}
                onApply={(starts, bestOf) => planRound(group.matches, starts, bestOf)}
              />
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {group.matches.map((match) => (
                  <MatchEditorCard
                    key={`${match.bracket}-${match.group_name}-${match.round_no}-${match.match_no}`}
                    format={stage.format}
                    match={match}
                    roster={rosterSet}
                    onChange={(patch) => patchMatch(match, patch)}
                    onLeave={() => void recompute()}
                  >
                    {free && (
                      <FreeMatchFields
                        match={match}
                        rounds={rounds + 1}
                        onChange={(patch) => patchMatch(match, patch)}
                        onMoveRound={(round) => moveToRound(match, round)}
                        onRemove={() => removeMatch(match)}
                      />
                    )}
                  </MatchEditorCard>
                ))}
              </div>
              {free && (
                <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => addToRound(group.matches, group.round)}>
                  <Plus />
                  Ajouter un match à la journée {group.round}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
