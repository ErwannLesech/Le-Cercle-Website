import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { InfoTip } from "@/components/ui/info-tip";
import { useI18n } from "@/contexts/AppProviders";
import {
  PLAYER_SOCIAL_LABEL,
  PLAYER_SOCIAL_NETWORKS,
  updateMyStory,
  type MyPlayer,
  type Player,
  type PlayerSocialNetwork,
  type PlayerStoryInput,
} from "@/data/teams";
import { isHttpUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

/*
  « Mon histoire » : le panneau « Récit » de l'administration (AdminPlayerEditor),
  ouvert au joueur lui-même depuis sa page Compte - phrase signature, champions,
  présentation, moment marquant, arrivée au Cercle, réseaux. Décision développeur du 2026-09-29,
  à valider avec le client. Rien d'autre n'est modifiable ici (équipe, poste,
  visibilité, certification : administration seulement).
*/

const LIMITS = { description: 500, quote: 200, story: 300, champion: 24 };
const CHAMPION_SLOTS = 3;
const CHAMPION_PLACEHOLDER = ["Lee Sin", "Viego", "Sett"];

const SOCIAL_PLACEHOLDER: Record<PlayerSocialNetwork, string> = {
  twitch: "https://www.twitch.tv/…",
  youtube: "https://www.youtube.com/@…",
  x: "https://x.com/…",
  instagram: "https://www.instagram.com/…",
  tiktok: "https://www.tiktok.com/@…",
  discord: "https://discord.gg/…",
  website: "https://…",
};

type TextKey = "description" | "description_en" | "quote" | "quote_en" | "highlight" | "highlight_en" | "arrival" | "arrival_en";

type Form = Record<TextKey, string> & {
  signature_champions: string[];
  socials: Record<PlayerSocialNetwork, string>;
};

const fromPlayer = (player: Player): Form => ({
  description: player.description ?? "",
  description_en: player.description_en ?? "",
  quote: player.quote ?? "",
  quote_en: player.quote_en ?? "",
  signature_champions: Array.from({ length: CHAMPION_SLOTS }, (_, index) => player.signature_champions[index]?.label ?? ""),
  highlight: player.highlight ?? "",
  highlight_en: player.highlight_en ?? "",
  arrival: player.arrival ?? "",
  arrival_en: player.arrival_en ?? "",
  socials: Object.fromEntries(
    PLAYER_SOCIAL_NETWORKS.map((network) => [network, player.socials[network] ?? ""]),
  ) as Record<PlayerSocialNetwork, string>,
});

const orNull = (value: string) => value.trim() || null;

const toInput = (form: Form): PlayerStoryInput => ({
  description: orNull(form.description),
  description_en: orNull(form.description_en),
  quote: orNull(form.quote),
  quote_en: orNull(form.quote_en),
  signature_champions: form.signature_champions.map((label) => label.trim()).filter(Boolean),
  highlight: orNull(form.highlight),
  highlight_en: orNull(form.highlight_en),
  arrival: orNull(form.arrival),
  arrival_en: orNull(form.arrival_en),
  socials: Object.fromEntries(
    PLAYER_SOCIAL_NETWORKS.flatMap((network) =>
      form.socials[network].trim() ? [[network, form.socials[network].trim()]] : [],
    ),
  ) as PlayerStoryInput["socials"],
});

export function MyStoryForm({
  player,
  onSaved,
  onDraft,
}: {
  player: Player;
  onSaved: (player: MyPlayer) => void;
  /** Brouillon en cours de saisie, pour l'aperçu en direct de la fiche (page Compte). */
  onDraft?: (draft: PlayerStoryInput) => void;
}) {
  const { t } = useI18n();
  const { notify } = useToast();
  const text = t.accountPage.story;
  const [form, setForm] = useState<Form>(() => fromPlayer(player));
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [badNetworks, setBadNetworks] = useState<PlayerSocialNetwork[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La fiche peut être rechargée (compte lié ou retiré) : on repart de ce que le serveur a.
  useEffect(() => setForm(fromPlayer(player)), [player]);
  // Chaque frappe alimente l'aperçu de la fiche publique, sans rien enregistrer.
  const draftCallback = useRef(onDraft);
  draftCallback.current = onDraft;
  useEffect(() => draftCallback.current?.(toInput(form)), [form]);

  const suffix = lang === "fr" ? "" : " (EN)";
  const descriptionKey: TextKey = lang === "fr" ? "description" : "description_en";
  const quoteKey: TextKey = lang === "fr" ? "quote" : "quote_en";
  const highlightKey: TextKey = lang === "fr" ? "highlight" : "highlight_en";
  const arrivalKey: TextKey = lang === "fr" ? "arrival" : "arrival_en";
  const hint = (base: string) => (lang === "en" ? text.englishHint : base);

  const setText = (key: TextKey, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const wrong = PLAYER_SOCIAL_NETWORKS.filter((network) => form.socials[network].trim() && !isHttpUrl(form.socials[network]));
    setBadNetworks(wrong);
    if (wrong.length > 0) return;
    setSaving(true);
    try {
      onSaved(await updateMyStory(toInput(form)));
      notify(text.saved);
    } catch {
      setError(text.failed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="story-form">
      <p className="text-sm text-muted-foreground">{text.intro}</p>

      <div className="mt-4 flex gap-1 border-b border-border" role="group" aria-label="FR / EN">
        {(["fr", "en"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={lang === key}
            onClick={() => setLang(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {key === "fr" ? "Français" : "English"}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-6">
        <Field
          id={`story-${descriptionKey}`}
          label={`${text.description}${suffix}`}
          hint={hint(text.descriptionHint)}
          counter={`${form[descriptionKey].length}/${LIMITS.description}`}
        >
          <textarea
            id={`story-${descriptionKey}`}
            rows={4}
            value={form[descriptionKey]}
            maxLength={LIMITS.description}
            onChange={(e) => setText(descriptionKey, e.target.value)}
            className={cn(inputClass, "py-2")}
          />
        </Field>

        <Field
          id={`story-${quoteKey}`}
          label={`${text.quote}${suffix}`}
          hint={hint(text.quoteHint)}
          counter={`${form[quoteKey].length}/${LIMITS.quote}`}
        >
          <input
            id={`story-${quoteKey}`}
            value={form[quoteKey]}
            maxLength={LIMITS.quote}
            onChange={(e) => setText(quoteKey, e.target.value)}
            className={cn(inputClass, "h-10 font-brush")}
          />
        </Field>

        <fieldset>
          <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[.1em]">
            {text.champions}
            <InfoTip label={`${t.help} : ${text.champions}`}>{text.championsTip}</InfoTip>
          </legend>
          <p className="mb-2 text-xs text-muted-foreground">{text.championsHint}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {form.signature_champions.map((label, index) => (
              <input
                key={index}
                value={label}
                maxLength={LIMITS.champion}
                placeholder={CHAMPION_PLACEHOLDER[index]}
                aria-label={`${text.champions} ${index + 1}`}
                onChange={(e) =>
                  setForm((current) => ({
                    ...current,
                    signature_champions: current.signature_champions.map((entry, position) =>
                      position === index ? e.target.value : entry,
                    ),
                  }))
                }
                className={cn(inputClass, "h-10")}
              />
            ))}
          </div>
        </fieldset>

        <Field
          id={`story-${highlightKey}`}
          label={`${text.highlight}${suffix}`}
          hint={hint(text.highlightHint)}
          counter={`${form[highlightKey].length}/${LIMITS.story}`}
        >
          <textarea
            id={`story-${highlightKey}`}
            rows={2}
            value={form[highlightKey]}
            maxLength={LIMITS.story}
            onChange={(e) => setText(highlightKey, e.target.value)}
            className={cn(inputClass, "py-2")}
          />
        </Field>

        <Field
          id={`story-${arrivalKey}`}
          label={`${text.arrival}${suffix}`}
          hint={hint(text.arrivalHint)}
          counter={`${form[arrivalKey].length}/${LIMITS.story}`}
        >
          <textarea
            id={`story-${arrivalKey}`}
            rows={2}
            value={form[arrivalKey]}
            maxLength={LIMITS.story}
            onChange={(e) => setText(arrivalKey, e.target.value)}
            className={cn(inputClass, "py-2")}
          />
        </Field>

        <section aria-labelledby="story-socials">
          <h4 id="story-socials" className="text-xs font-semibold uppercase tracking-[.1em]">
            {text.socials}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground">{text.socialsHint}</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {PLAYER_SOCIAL_NETWORKS.map((network) => (
              <Field
                key={network}
                id={`story-social-${network}`}
                label={PLAYER_SOCIAL_LABEL[network]}
                error={badNetworks.includes(network) ? text.invalidUrl : undefined}
              >
                <input
                  id={`story-social-${network}`}
                  type="url"
                  inputMode="url"
                  placeholder={SOCIAL_PLACEHOLDER[network]}
                  value={form.socials[network]}
                  onChange={(e) => {
                    setForm((current) => ({ ...current, socials: { ...current.socials, [network]: e.target.value } }));
                    setBadNetworks((current) => current.filter((entry) => entry !== network));
                  }}
                  className={cn(inputClass, "h-10")}
                  aria-invalid={badNetworks.includes(network) ? true : undefined}
                  aria-describedby={badNetworks.includes(network) ? `story-social-${network}-message` : undefined}
                />
              </Field>
            ))}
          </div>
        </section>
      </div>

      {error && (
        <p role="alert" className="mt-5 text-xs text-primary">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-ink mt-6" disabled={saving}>
        {saving ? text.saving : text.save}
      </button>
    </form>
  );
}
