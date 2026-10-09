import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react";
import { CheckField } from "@/components/admin/CheckField";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { ApiError } from "@/data/http";
import { adminCreateAccount, adminDeleteAccount, adminUpdateAccount, type RiotAccount } from "@/data/riot";
import {
  adminCreatePlayer,
  adminDeletePlayer,
  adminGetPlayer,
  adminListTeams,
  adminUpdatePlayer,
  PLAYER_SOCIAL_LABEL,
  PLAYER_SOCIAL_NETWORKS,
  POSITION_LABEL,
  POSITIONS,
  type PlayerAdmin,
  type PlayerInput,
  type PlayerSocialNetwork,
  type Position,
} from "@/data/teams";
import { useAuth } from "@/contexts/AppProviders";
import { useAsync } from "@/hooks/useAsync";
import { isHttpUrl, isImageUrl } from "@/lib/validation";
import { cn } from "@/lib/utils";

/*
  Fiche joueur côté administration.

  Seul le pseudo est obligatoire (étoile rouge). Le reste - récit, réseaux,
  comptes Riot - enrichit la fiche publique, qui s'adapte à ce qui est rempli :
  un champ laissé vide ne laisse aucun trou sur le site.

  La saisie est rangée en cinq onglets plutôt qu'empilée : Profil (qui est la personne,
  où elle joue), Histoire (ce qui donne vie à la fiche), Réseaux, Riot Games (ses comptes
  de jeu) et Réglages (visibilité, certification, modération). L'avatar, le pays et la date
  d'arrivée restent en colonne de droite, quel que soit l'onglet.

  Aucune donnée d'état civil ici (RGPD) : un pseudo public, rien de plus.
*/

const MAX_SIGNATURE_CHAMPIONS = 3;
/**
 * Comptes Riot par joueur : le compte principal et deux smurfs. Limite de produit,
 * tenue ici seulement - la base et l'API n'en imposent aucune, pour ne pas gêner les
 * comptes ajoutés par le bot Discord ni ceux de la communauté au classement.
 */
const MAX_RIOT_ACCOUNTS = 3;

/** Panneaux de saisie, dans l'ordre des onglets. */
const PANELS = ["general", "story", "socials", "riot", "admin"] as const;
type Panel = (typeof PANELS)[number];

const PANEL_LABEL: Record<Panel, string> = {
  general: "Profil",
  story: "Histoire",
  socials: "Réseaux",
  riot: "Riot Games",
  admin: "Réglages",
};

/** Où corriger une erreur : sert à ouvrir le bon panneau après un envoi refusé. */
const PANEL_OF_ERROR: Record<string, Panel> = { handle: "general", socials: "socials" };

type Form = {
  handle: string;
  /**
   * Riot ID de ses comptes (« Pseudo#EUW »), le principal en premier. Rattachés à
   * l'enregistrement : on peut donc les saisir dès la création de la fiche.
   */
  riot_ids: string[];
  /** Équipes cochées, dans l'ordre du clic : la première est l'équipe principale. */
  team_ids: string[];
  position: Position;
  is_substitute: boolean;
  avatar_url: string;
  country: string;
  description: string;
  description_en: string;
  quote: string;
  quote_en: string;
  signature_champions: string[];
  highlight: string;
  highlight_en: string;
  arrival: string;
  arrival_en: string;
  socials: Record<PlayerSocialNetwork, string>;
  discord_id: string;
  joined_on: string;
  sort_order: string;
  is_visible: boolean;
  is_global_staff: boolean;
  is_approved: boolean;
  is_locked: boolean;
};

const LIMITS = { handle: 60, description: 500, quote: 200, story: 300, champion: 24 };

const SOCIAL_PLACEHOLDER: Record<PlayerSocialNetwork, string> = {
  twitch: "https://www.twitch.tv/…",
  youtube: "https://www.youtube.com/@…",
  x: "https://x.com/…",
  instagram: "https://www.instagram.com/…",
  tiktok: "https://www.tiktok.com/@…",
  discord: "https://discord.gg/…",
  website: "https://…",
};

const noSocials = () =>
  Object.fromEntries(PLAYER_SOCIAL_NETWORKS.map((network) => [network, ""])) as Record<PlayerSocialNetwork, string>;

const orNull = (value: string) => value.trim() || null;

const blank = (): Form => ({
  handle: "",
  riot_ids: Array.from({ length: MAX_RIOT_ACCOUNTS }, () => ""),
  team_ids: [],
  position: "mid",
  is_substitute: false,
  avatar_url: "",
  country: "",
  description: "",
  description_en: "",
  quote: "",
  quote_en: "",
  signature_champions: ["", "", ""],
  highlight: "",
  highlight_en: "",
  arrival: "",
  arrival_en: "",
  socials: noSocials(),
  discord_id: "",
  joined_on: "",
  sort_order: "0",
  is_visible: true,
  is_global_staff: false,
  is_approved: false,
  is_locked: false,
});

const fromPlayer = (player: PlayerAdmin): Form => ({
  handle: player.handle,
  // L'API renvoie le compte principal en tête : le premier emplacement est donc le sien.
  riot_ids: Array.from({ length: MAX_RIOT_ACCOUNTS }, (_, index) => player.accounts[index]?.riot_id ?? ""),
  team_ids: player.teams.map((team) => team.id),
  position: (POSITIONS as readonly string[]).includes(player.position) ? (player.position as Position) : "other",
  is_substitute: player.is_substitute,
  avatar_url: player.custom_avatar_url ?? "",
  country: player.country ?? "",
  description: player.description ?? "",
  description_en: player.description_en ?? "",
  quote: player.quote ?? "",
  quote_en: player.quote_en ?? "",
  signature_champions: [0, 1, 2].map((index) => player.signature_champions[index]?.label ?? ""),
  highlight: player.highlight ?? "",
  highlight_en: player.highlight_en ?? "",
  arrival: player.arrival ?? "",
  arrival_en: player.arrival_en ?? "",
  socials: { ...noSocials(), ...player.socials },
  discord_id: player.discord_id ?? "",
  joined_on: player.joined_on ?? "",
  sort_order: String(player.sort_order),
  is_visible: player.is_visible,
  is_global_staff: player.is_global_staff,
  is_approved: player.is_approved,
  is_locked: player.is_locked,
});

/** Réseaux renseignés seulement (les champs vides sont ignorés). */
const filledSocials = (socials: Form["socials"]) =>
  Object.fromEntries(
    PLAYER_SOCIAL_NETWORKS.flatMap((network) => (socials[network].trim() ? [[network, socials[network].trim()]] : [])),
  ) as PlayerInput["socials"];

function toInput(form: Form): PlayerInput {
  return {
    handle: form.handle.trim(),
    team_ids: form.team_ids,
    position: form.position,
    is_substitute: form.is_substitute,
    avatar_url: orNull(form.avatar_url),
    country: orNull(form.country),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    quote: orNull(form.quote),
    quote_en: orNull(form.quote_en),
    signature_champions: form.signature_champions.map((label) => label.trim()).filter(Boolean),
    highlight: orNull(form.highlight),
    highlight_en: orNull(form.highlight_en),
    arrival: orNull(form.arrival),
    arrival_en: orNull(form.arrival_en),
    socials: filledSocials(form.socials),
    discord_id: orNull(form.discord_id),
    joined_on: orNull(form.joined_on),
    sort_order: Number(form.sort_order.trim() || "0"),
    is_visible: form.is_visible,
    is_global_staff: form.is_global_staff,
    is_approved: form.is_approved,
    is_locked: form.is_locked,
  };
}

/** « Pseudo#EUW » : 3 à 16 caractères, puis 2 à 5 pour le tag (mêmes règles que Riot). */
const RIOT_ID = /^[^#\s][^#]{1,14}[^#\s]#[A-Za-z0-9]{2,5}$/;

/** Riot ID saisis, nettoyés, sans doublon (la casse ne compte pas). */
function typedRiotIds(form: Form): string[] {
  const seen = new Set<string>();
  return form.riot_ids
    .map((value) => value.trim())
    .filter((value) => {
      const key = value.toLowerCase();
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.handle.trim()) errors.handle = "Le pseudo est obligatoire.";
  form.riot_ids.forEach((value, index) => {
    if (value.trim() && !RIOT_ID.test(value.trim()))
      errors[`riot_id_${index}`] = "Riot ID attendu sous la forme « Pseudo#EUW ».";
  });
  if (typedRiotIds(form).length !== form.riot_ids.filter((value) => value.trim()).length)
    errors.riot_id_0 = "Le même compte est saisi deux fois.";
  if (form.country.trim() && !/^[A-Za-z]{2}$/.test(form.country.trim()))
    errors.country = "Code pays sur 2 lettres (ex. « fr »).";
  if (form.avatar_url.trim() && !isImageUrl(form.avatar_url))
    errors.avatar_url = "Adresse invalide : elle doit commencer par https://";
  const badNetworks = PLAYER_SOCIAL_NETWORKS.filter((network) => form.socials[network].trim() && !isHttpUrl(form.socials[network]));
  if (badNetworks.length > 0)
    errors.socials = `Adresse invalide (elle doit commencer par https://) : ${badNetworks.map((n) => PLAYER_SOCIAL_LABEL[n]).join(", ")}.`;
  if (!/^-?\d+$/.test(form.sort_order.trim() || "0")) errors.sort_order = "Un nombre entier.";
  return errors;
}

/** État d'un compte déjà rattaché, en une ligne sous son Riot ID. */
const accountState = (account: RiotAccount) =>
  account.tier === "UNRANKED"
    ? "Rattaché - pas encore de rang (synchronisation en attente)."
    : `Rattaché - ${account.tier} ${account.division ?? ""} · ${account.league_points} LP.`;

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof ApiError && failure.status === 401
    ? "Ta session a expiré : reconnecte-toi puis réessaie."
    : failure instanceof Error
      ? failure.message
      : fallback;

export function AdminPlayerEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const { user } = useAuth();
  // Le verrouillage de modération est réservé à la permission « joueurs » complète : un manager
  // d'équipe n'a pas la main dessus (le serveur l'ignore de toute façon).
  const canLock = Boolean(user?.permissions.includes("players"));
  const loaded = useAsync(() => (id ? adminGetPlayer(id) : Promise.resolve(null)), [id]);
  const teams = useAsync(adminListTeams, []);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<PlayerAdmin | null>(null);
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [panel, setPanel] = useState<Panel>("general");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [riotErrors, setRiotErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (loaded.data) {
      setForm(fromPlayer(loaded.data));
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  };
  const updateSocial = (network: PlayerSocialNetwork, value: string) => {
    setForm((current) => ({ ...current, socials: { ...current.socials, [network]: value } }));
    if (errors.socials) setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== "socials")));
  };
  const updateRiotId = (index: number, value: string) => {
    setForm((current) => ({
      ...current,
      riot_ids: current.riot_ids.map((entry, position) => (position === index ? value : entry)),
    }));
    setRiotErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== `riot_id_${index}`)));
  };
  const updateChampion = (index: number, value: string) =>
    setForm((current) => ({
      ...current,
      signature_champions: current.signature_champions.map((label, position) => (position === index ? value : label)),
    }));

  /**
   * Met les comptes Riot en accord avec les emplacements saisis : rattache les
   * nouveaux, détache ceux qu'on a effacés, et donne le premier emplacement comme
   * compte principal.
   *
   * Volontairement non bloquant : la fiche est déjà enregistrée, et l'ajout d'un
   * compte est le seul geste du site qui appelle Riot (clé absente ou Riot ID inconnu
   * = message sous l'emplacement concerné, pas un échec d'enregistrement).
   */
  const syncAccounts = async (player: PlayerAdmin) => {
    const wanted = typedRiotIds(form);
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const current = player.accounts;
    if (wanted.length === current.length && wanted.every((value, index) => same(value, current[index]?.riot_id ?? "")))
      return;

    const failures: Record<string, string> = {};
    // Effacés : supprimés, pas seulement détachés - sinon le compte reste au
    // classement sans joueur et sans aucun moyen, ensuite, de le retrouver ou
    // de l'effacer (aucune page d'administration ne liste les comptes orphelins).
    for (const account of current.filter((entry) => !wanted.some((value) => same(value, entry.riot_id)))) {
      try {
        await adminDeleteAccount(account.id);
      } catch (failure) {
        failures.riot_id_0 = messageOf(failure, `« ${account.riot_id} » n’a pas pu être supprimé.`);
      }
    }
    for (const [index, riotId] of wanted.entries()) {
      const existing = current.find((entry) => same(entry.riot_id, riotId));
      try {
        if (!existing) await adminCreateAccount({ riot_id: riotId, player_id: player.id, is_main: index === 0 });
        else if (index === 0 && !same(current[0]?.riot_id ?? "", riotId))
          await adminUpdateAccount(existing.id, { player_id: player.id, is_main: true, is_visible: true });
      } catch (failure) {
        failures[`riot_id_${index}`] = messageOf(failure, "Ce compte n’a pas pu être rattaché.");
      }
    }

    const refreshed = await adminGetPlayer(player.id);
    setSaved(refreshed);
    setForm(fromPlayer(refreshed));
    setRiotErrors(failures);
    if (Object.keys(failures).length > 0) setPanel("riot");
    else if (refreshed.accounts.length > current.length) notify("Compte rattaché - son rang arrivera à la prochaine synchronisation.");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      const faulty = Object.keys(found).find((key) => PANEL_OF_ERROR[key]);
      if (faulty) setPanel(PANEL_OF_ERROR[faulty]);
      setFormError("Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    setRiotErrors({});
    try {
      const result = isNew ? await adminCreatePlayer(toInput(form)) : await adminUpdatePlayer(id, toInput(form));
      setSaved(result);
      setForm(fromPlayer(result));
      notify(`Joueur enregistré - ${result.is_visible ? "visible sur le site" : "masqué du site"}.`);
      await syncAccounts(result);
      if (isNew) navigate(`/admin/joueurs/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      setFormError(messageOf(failure, "L’enregistrement a échoué."));
    } finally {
      setSaving(false);
    }
  };

  if (!isNew && loaded.loading && !saved)
    return (
      <p role="status" className="py-16 text-center text-sm text-muted-foreground">
        Chargement…
      </p>
    );
  if (!isNew && loaded.error)
    return (
      <div role="alert" className="border border-border p-8 text-center">
        <p>
          {loaded.error instanceof ApiError && loaded.error.status === 404
            ? "Ce joueur n’existe pas."
            : "Impossible de charger le joueur."}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/joueurs">Retour à la liste</Link>
        </Button>
      </div>
    );

  const describe = (key: string) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const suffix = lang === "fr" ? "" : " (EN)";
  const descriptionKey = lang === "fr" ? "description" : "description_en";
  const quoteKey = lang === "fr" ? "quote" : "quote_en";
  const highlightKey = lang === "fr" ? "highlight" : "highlight_en";
  const arrivalKey = lang === "fr" ? "arrival" : "arrival_en";
  const englishHint = lang === "en" ? "Facultatif : sans version anglaise, le texte français est affiché." : "Facultatif.";

  return (
    <form onSubmit={submit} noValidate>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/joueurs">
          <ArrowLeft />
          Joueurs
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouveau joueur" : "Modifier le joueur"}</h1>
            {!isNew && !form.is_visible && <span className="status-chip">Masqué</span>}
            {!isNew && saved?.is_locked && <span className="status-chip">Verrouillée</span>}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          {saved && saved.teams.length > 0 && (
            <Button asChild variant="outline">
              <Link to="/equipes" target="_blank" rel="noopener">
                Voir sur le site
                <ExternalLink />
              </Link>
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </header>

      {formError && (
        <p role="alert" className="mt-6 border border-primary/60 bg-secondary p-3 text-sm">
          {formError}
        </p>
      )}

      <p className="mt-6 text-sm text-muted-foreground">
        Seuls les champs marqués d’une <span className="text-primary">*</span> sont obligatoires ; la fiche s’adapte à ce
        qui est rempli.
      </p>

      {/* Cinq panneaux : qui est la personne (profil), ce qu'on raconte d'elle (histoire), ses réseaux, ses
          comptes de jeu, puis les réglages réservés à l'administration (visibilité, certification, modération).
          Tout reste dans le même formulaire : un seul bouton « Enregistrer ». */}
      <div className="mt-6 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Sections de la fiche">
        {PANELS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={panel === key}
            onClick={() => setPanel(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {PANEL_LABEL[key]}
            {key === "riot" && saved && saved.accounts.length > 0 && (
              <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">({saved.accounts.length})</span>
            )}
          </button>
        ))}
      </div>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {/* Le choix de la langue ne concerne que les panneaux qui portent du texte. */}
          {(panel === "general" || panel === "story") && (
            <div className="flex gap-1 border-b border-border" role="group" aria-label="Langue du contenu">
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
          )}

          {panel === "general" && (
            <>
            <Field id="handle" label="Pseudo" required error={errors.handle} counter={`${form.handle.length}/${LIMITS.handle}`}>
              <input
                id="handle"
                value={form.handle}
                maxLength={LIMITS.handle}
                onChange={(e) => update("handle", e.target.value)}
                className={cn(inputClass, "h-11 font-display text-xl")}
                {...describe("handle")}
              />
            </Field>

            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Équipes</legend>
              <p className="mb-2 text-xs text-muted-foreground">
                {form.team_ids.length === 0
                  ? "Aucune équipe : la fiche rejoint le staff du Cercle."
                  : `La personne figure dans chaque équipe cochée (un manager de deux équipes les coche toutes les deux). Équipe principale : ${
                      (teams.data ?? []).find((team) => team.id === form.team_ids[0])?.name ?? "-"
                    }, la première cochée.`}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(teams.data ?? []).map((team) => (
                  <CheckField
                    key={team.id}
                    id={`team-${team.id}`}
                    label={team.name}
                    checked={form.team_ids.includes(team.id)}
                    onChange={(checked) =>
                      update(
                        "team_ids",
                        checked ? [...form.team_ids, team.id] : form.team_ids.filter((id) => id !== team.id),
                      )
                    }
                  />
                ))}
              </div>
            </fieldset>

            <div className="grid gap-6 sm:grid-cols-2">
              <Field id="position" label="Poste" hint="Les titulaires s’affichent dans l’ordre top, jungle, mid, ADC, support.">
                <select
                  id="position"
                  value={form.position}
                  onChange={(e) => update("position", e.target.value as Position)}
                  className={cn(inputClass, "h-10")}
                >
                  {POSITIONS.map((position) => (
                    <option key={position} value={position}>
                      {POSITION_LABEL[position]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <CheckField
              id="is_substitute"
              label="Remplaçant"
              checked={form.is_substitute}
              onChange={(checked) => update("is_substitute", checked)}
            />

            <Field
              id={descriptionKey}
              label={`Présentation${suffix}`}
              hint={englishHint}
              counter={`${form[descriptionKey].length}/${LIMITS.description}`}
            >
              <textarea
                id={descriptionKey}
                rows={4}
                value={form[descriptionKey]}
                maxLength={LIMITS.description}
                onChange={(e) => update(descriptionKey, e.target.value)}
                className={cn(inputClass, "py-2")}
              />
            </Field>

            <Field
              id={quoteKey}
              label={`Phrase signature${suffix}`}
              hint="Ce qui le représente, en une phrase."
              counter={`${form[quoteKey].length}/${LIMITS.quote}`}
            >
              <input
                id={quoteKey}
                value={form[quoteKey]}
                maxLength={LIMITS.quote}
                onChange={(e) => update(quoteKey, e.target.value)}
                className={cn(inputClass, "h-10 font-brush")}
              />
            </Field>

            </>
          )}

          {panel === "story" && (
            <>
            <section aria-labelledby="story-title">
              <h2 id="story-title" className="font-display text-2xl">
                Son histoire
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Champions, moment marquant, arrivée au Cercle. Tout est facultatif : un bloc vide n’apparaît pas sur
                le site.
              </p>

              <div className="mt-5 space-y-6">
                <fieldset>
                  <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[.1em]">
                    Champions signature
                    <InfoTip label="Aide : champions signature">
                      À remplir seulement pour en imposer d’autres, avec le nom du jeu (« Lee Sin »).
                    </InfoTip>
                  </legend>
                  <p className="mb-2 text-xs text-muted-foreground">
                    Laisse vide pour afficher les {MAX_SIGNATURE_CHAMPIONS} champions les plus joués du compte Riot.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {form.signature_champions.map((label, index) => (
                      <input
                        key={index}
                        value={label}
                        maxLength={LIMITS.champion}
                        placeholder={["Lee Sin", "Viego", "Sett"][index]}
                        aria-label={`Champion signature ${index + 1}`}
                        onChange={(e) => updateChampion(index, e.target.value)}
                        className={cn(inputClass, "h-10")}
                      />
                    ))}
                  </div>
                </fieldset>

                <Field
                  id={highlightKey}
                  label={`Moment marquant${suffix}`}
                  hint="Un souvenir de compétition, une anecdote."
                  counter={`${form[highlightKey].length}/${LIMITS.story}`}
                >
                  <textarea
                    id={highlightKey}
                    rows={2}
                    value={form[highlightKey]}
                    maxLength={LIMITS.story}
                    onChange={(e) => update(highlightKey, e.target.value)}
                    className={cn(inputClass, "py-2")}
                  />
                </Field>

                <Field
                  id={arrivalKey}
                  label={`Arrivée au Cercle${suffix}`}
                  hint="Comment il est arrivé ; la date se règle à droite."
                  counter={`${form[arrivalKey].length}/${LIMITS.story}`}
                >
                  <textarea
                    id={arrivalKey}
                    rows={2}
                    value={form[arrivalKey]}
                    maxLength={LIMITS.story}
                    onChange={(e) => update(arrivalKey, e.target.value)}
                    className={cn(inputClass, "py-2")}
                  />
                </Field>
              </div>
            </section>

            </>
          )}

          {panel === "socials" && (
            <>
            <section aria-labelledby="socials-title">
              <h2 id="socials-title" className="font-display text-2xl">
                Réseaux
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">Seuls les réseaux renseignés sont affichés.</p>
              {errors.socials && (
                <p role="alert" className="mt-2 text-xs text-primary">
                  {errors.socials}
                </p>
              )}
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {PLAYER_SOCIAL_NETWORKS.map((network) => (
                  <Field key={network} id={`social-${network}`} label={PLAYER_SOCIAL_LABEL[network]}>
                    <input
                      id={`social-${network}`}
                      type="url"
                      inputMode="url"
                      placeholder={SOCIAL_PLACEHOLDER[network]}
                      value={form.socials[network]}
                      onChange={(e) => updateSocial(network, e.target.value)}
                      className={cn(inputClass, "h-10")}
                    />
                  </Field>
                ))}
              </div>
            </section>
            </>
          )}

          {panel === "riot" && (
            <>
            <div>
              <h2 className="font-display text-2xl">Comptes de jeu</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {MAX_RIOT_ACCOUNTS} au plus. Le premier apporte le rang et les champions de la fiche. Ils sont rattachés
                à l’enregistrement, même sur une fiche neuve.
              </p>
            </div>

            <div className="space-y-5">
              {form.riot_ids.map((value, index) => {
                const key = `riot_id_${index}`;
                const attached = saved?.accounts.find(
                  (account) => account.riot_id.toLowerCase() === value.trim().toLowerCase(),
                );
                return (
                  <Field
                    key={key}
                    id={key}
                    label={index === 0 ? "Compte principal" : `Smurf ${index}`}
                    hint={attached ? accountState(attached) : index === 0 ? "Riot ID complet, « Pseudo#EUW »." : undefined}
                    error={riotErrors[key]}
                  >
                    <input
                      id={key}
                      value={value}
                      maxLength={32}
                      placeholder="R-One#EUW"
                      autoCapitalize="none"
                      spellCheck={false}
                      onChange={(e) => updateRiotId(index, e.target.value)}
                      className={cn(inputClass, "h-10")}
                      {...(riotErrors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {})}
                    />
                  </Field>
                );
              })}
            </div>

            <p className="text-xs text-muted-foreground">
              Effacer un Riot ID supprime le compte, y compris du classement. Supprimer le joueur supprime ses comptes.
            </p>
            </>
          )}

          {panel === "admin" && (
            <>
            <div>
              <h2 className="font-display text-2xl">Réglages</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Visibilité, certification et modération : ce que seule l’administration règle.
              </p>
            </div>

          <Field
            id="discord_id"
            label="Identifiant Discord"
            hint="Relie la fiche au compte du site."
            tip="C’est le numéro du compte, pas le pseudo. Dans Discord : Paramètres, Avancés, activer le mode développeur, puis clic droit sur le profil et « Copier l’identifiant utilisateur »."
          >
            <input
              id="discord_id"
              inputMode="numeric"
              value={form.discord_id}
              maxLength={20}
              onChange={(e) => update("discord_id", e.target.value)}
              className={cn(inputClass, "h-10")}
            />
          </Field>

          <Field id="sort_order" label="Ordre d’affichage" hint="Le plus petit en premier dans l’effectif." error={errors.sort_order}>
            <input
              id="sort_order"
              inputMode="numeric"
              value={form.sort_order}
              onChange={(e) => update("sort_order", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("sort_order")}
            />
          </Field>

          <CheckField
            id="is_visible"
            label="Visible sur le site"
            checked={form.is_visible}
            onChange={(checked) => update("is_visible", checked)}
          />

          <CheckField
            id="is_global_staff"
            label="Staff global (sans équipe)"
            checked={form.is_global_staff}
            onChange={(checked) => update("is_global_staff", checked)}
            tip="Pour le staff qui n’est dans aucune équipe (head coach, manager général, recruteur…). Seuls ces profils et les joueurs rattachés à une équipe apparaissent sur la page publique Équipes. Un joueur de la communauté ajouté par le bot Discord reste décoché : tu le gères ici, il n’est pas listé."
          />

          <CheckField
            id="is_approved"
            label="Certifié par Le Cercle"
            checked={form.is_approved}
            disabled={form.is_locked}
            onChange={(checked) => update("is_approved", checked)}
            tip="Affiche un sceau dans la fiche du joueur, pour distinguer la structure et sa communauté proche de n’importe qui ayant lié un compte. Le joueur ne peut pas se certifier lui-même. Seul un joueur certifié peut proposer des actualités."
          />

          {canLock && !isNew && (
            <>
              <CheckField
                id="is_locked"
                strong
                label="Verrouiller la fiche (modération)"
                checked={form.is_locked}
                onChange={(checked) => {
                  update("is_locked", checked);
                  if (checked) update("is_approved", false);
                }}
                hint="À réserver aux abus. À l’enregistrement, la présentation et le récit sont effacés et la certification est retirée."
                tip="Le joueur passe en lecture seule : il ne peut plus modifier sa fiche, lier de compte Riot ni écrire d’actualité. La phrase signature devient « Le Cercle modération ». Décocher lève le verrou, mais les textes effacés ne reviennent pas et la certification est à re-cocher. Tout est tracé dans le journal."
              />
            </>
          )}
            </>
          )}
        </div>

        <aside className="space-y-6">
          <ImageField
            id="avatar_url"
            label="Avatar"
            hint="Sans image : l’icône d’invocateur du compte Riot, puis les initiales."
            value={form.avatar_url}
            onChange={(value) => update("avatar_url", value)}
            error={errors.avatar_url}
            previewAlt={`Avatar de ${form.handle || "ce joueur"}`}
            previewClassName="aspect-square rounded-full object-cover"
            spec={IMAGE_SPECS.playerAvatar}
          />

          <Field id="country" label="Pays" hint="Code à 2 lettres (fr, be, ch…), affiché en drapeau." error={errors.country}>
            <input
              id="country"
              value={form.country}
              maxLength={2}
              autoCapitalize="none"
              placeholder="fr"
              onChange={(e) => update("country", e.target.value)}
              className={cn(inputClass, "h-10 w-24")}
              {...describe("country")}
            />
          </Field>

          <Field id="joined_on" label="Arrivé le">
            <input
              id="joined_on"
              type="date"
              value={form.joined_on}
              onChange={(e) => update("joined_on", e.target.value)}
              className={cn(inputClass, "h-10")}
            />
          </Field>

          {!isNew && (
            <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
              <Trash2 />
              Supprimer le joueur
            </Button>
          )}
        </aside>
      </div>

      <ConfirmDelete
        title={confirmingDelete ? form.handle : null}
        question="Supprimer ce joueur ?"
        consequence="sera supprimé définitivement, avec ses comptes Riot."
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeletePlayer(id);
          notify("Joueur supprimé.");
          navigate("/admin/joueurs", { replace: true });
        }}
      />
    </form>
  );
}
