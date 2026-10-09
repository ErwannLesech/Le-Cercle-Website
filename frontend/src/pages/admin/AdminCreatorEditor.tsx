import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { Field, inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { IMAGE_SPECS } from "@/lib/imageSpecs";
import { useToast } from "@/components/feedback/Toast";
import { CreatorCard } from "@/components/creators/CreatorCards";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/data/http";
import {
  adminCreateCreator,
  adminDeleteCreator,
  adminGetCreator,
  adminSetCreatorLive,
  adminSyncCreatorTwitch,
  adminUpdateCreator,
  SOCIAL_LABEL,
  SOCIAL_NETWORKS,
  twitchUrl,
  type Creator,
  type CreatorAdmin,
  type CreatorInput,
  type SocialNetwork,
} from "@/data/creators";
import { useAsync } from "@/hooks/useAsync";
import { isHttpUrl, isImageUrl, parseTwitchLogin } from "@/lib/validation";
import { cn } from "@/lib/utils";

type Form = {
  handle: string;
  twitch_login: string;
  avatar_url: string;
  game: string;
  role: string;
  role_en: string;
  description: string;
  description_en: string;
  socials: Record<SocialNetwork, string>;
  sort_order: string;
  is_visible: boolean;
};

const LIMITS = { handle: 60, game: 60, role: 60, description: 500 };

const SOCIAL_PLACEHOLDER: Record<SocialNetwork, string> = {
  youtube: "https://www.youtube.com/@…",
  x: "https://x.com/…",
  instagram: "https://www.instagram.com/…",
  tiktok: "https://www.tiktok.com/@…",
  discord: "https://discord.gg/…",
  website: "https://…",
};

const noSocials = () => Object.fromEntries(SOCIAL_NETWORKS.map((network) => [network, ""])) as Record<SocialNetwork, string>;

const blank = (): Form => ({
  handle: "",
  twitch_login: "",
  avatar_url: "",
  game: "",
  role: "",
  role_en: "",
  description: "",
  description_en: "",
  socials: noSocials(),
  sort_order: "0",
  is_visible: true,
});

const fromCreator = (creator: CreatorAdmin): Form => ({
  handle: creator.handle,
  twitch_login: creator.twitch_login,
  avatar_url: creator.avatar_url ?? "",
  game: creator.game ?? "",
  role: creator.role ?? "",
  role_en: creator.role_en ?? "",
  description: creator.description ?? "",
  description_en: creator.description_en ?? "",
  socials: { ...noSocials(), ...creator.socials },
  sort_order: String(creator.sort_order),
  is_visible: creator.is_visible,
});

const orNull = (value: string) => value.trim() || null;

/** Autres réseaux renseignés (les champs vides sont ignorés). */
const filledSocials = (socials: Form["socials"]) =>
  Object.fromEntries(
    SOCIAL_NETWORKS.flatMap((network) => (socials[network].trim() ? [[network, socials[network].trim()]] : [])),
  ) as CreatorInput["socials"];

function toInput(form: Form): CreatorInput {
  return {
    handle: form.handle.trim(),
    twitch_login: parseTwitchLogin(form.twitch_login) ?? form.twitch_login.trim(),
    avatar_url: orNull(form.avatar_url),
    game: orNull(form.game),
    role: orNull(form.role),
    role_en: orNull(form.role_en),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    socials: filledSocials(form.socials),
    sort_order: Number(form.sort_order.trim() || "0"),
    is_visible: form.is_visible,
  };
}

/** Contrôles avant l'envoi ; le backend revalide tout (ces messages évitent juste un aller-retour). */
function validate(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.handle.trim()) errors.handle = "Le pseudo est obligatoire.";
  if (!form.twitch_login.trim()) errors.twitch_login = "La chaîne Twitch est obligatoire.";
  else if (!parseTwitchLogin(form.twitch_login))
    errors.twitch_login = "Identifiant invalide : 3 à 25 lettres, chiffres ou _ (ou l’adresse de la chaîne).";
  if (form.avatar_url.trim() && !isImageUrl(form.avatar_url))
    errors.avatar_url = "Adresse invalide : elle doit commencer par https://";
  const badNetworks = SOCIAL_NETWORKS.filter((network) => form.socials[network].trim() && !isHttpUrl(form.socials[network]));
  if (badNetworks.length > 0)
    errors.socials = `Adresse invalide (elle doit commencer par https://) : ${badNetworks.map((n) => SOCIAL_LABEL[n]).join(", ")}.`;
  if (!/^-?\d+$/.test(form.sort_order.trim() || "0")) errors.sort_order = "Un nombre entier.";
  return errors;
}

/** Fiche telle que le site la montrera (champs invalides ignorés plutôt que cassés). */
function previewOf(form: Form, isLive: boolean): Creator {
  return {
    id: "preview",
    handle: form.handle.trim() || "Pseudo",
    twitch_login: parseTwitchLogin(form.twitch_login) ?? "twitch",
    avatar_url: isImageUrl(form.avatar_url) ? form.avatar_url.trim() : null,
    game: orNull(form.game),
    role: orNull(form.role),
    role_en: orNull(form.role_en),
    description: orNull(form.description),
    description_en: orNull(form.description_en),
    socials: Object.fromEntries(
      Object.entries(filledSocials(form.socials)).filter(([, url]) => isHttpUrl(url)),
    ) as Creator["socials"],
    is_live: isLive,
  };
}

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof ApiError && failure.status === 401
    ? "Ta session a expiré : reconnecte-toi puis réessaie."
    : failure instanceof Error
      ? failure.message
      : fallback;

export function AdminCreatorEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { notify } = useToast();
  const loaded = useAsync(() => (id ? adminGetCreator(id) : Promise.resolve(null)), [id]);

  const [form, setForm] = useState<Form>(blank);
  const [saved, setSaved] = useState<CreatorAdmin | null>(null); // dernière version enregistrée
  const [lang, setLang] = useState<"fr" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [twitchBusy, setTwitchBusy] = useState(false);
  const [twitchError, setTwitchError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (loaded.data) {
      setForm(fromCreator(loaded.data));
      setSaved(loaded.data);
    }
  }, [loaded.data]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key])
      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)));
  };
  const updateSocial = (network: SocialNetwork, value: string) => {
    setForm((current) => ({ ...current, socials: { ...current.socials, [network]: value } }));
    if (errors.socials)
      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== "socials")));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      setFormError("Certains champs sont à corriger.");
      return;
    }
    setSaving(true);
    try {
      const result = isNew ? await adminCreateCreator(toInput(form)) : await adminUpdateCreator(id, toInput(form));
      setSaved(result);
      setForm(fromCreator(result));
      setTwitchError(null);
      notify(
        `Créateur enregistré - ${result.is_visible ? "visible sur le site" : "masqué du site"}${
          result.twitch_tracking ? "." : ". Suivi Twitch inactif : voir « Statut Twitch »."
        }`,
      );
      if (isNew) navigate(`/admin/createurs/${result.id}`, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && Object.keys(failure.fields).length > 0) setErrors(failure.fields);
      // Chaîne déjà présente dans le roster : l'erreur se lit sous le champ concerné.
      if (failure instanceof ApiError && failure.status === 409) setErrors({ twitch_login: failure.message });
      setFormError(messageOf(failure, "L’enregistrement a échoué."));
    } finally {
      setSaving(false);
    }
  };

  /** Action Twitch sur la fiche enregistrée (bascule du badge, relance du suivi). */
  const twitchAction = async (action: (creatorId: string) => Promise<CreatorAdmin>, done: string) => {
    if (!id) return;
    setTwitchBusy(true);
    setTwitchError(null);
    try {
      setSaved(await action(id));
      notify(done);
    } catch (failure) {
      setTwitchError(messageOf(failure, "L’opération a échoué."));
    } finally {
      setTwitchBusy(false);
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
        <p>{loaded.error instanceof ApiError && loaded.error.status === 404 ? "Ce créateur n’existe pas." : "Impossible de charger le créateur."}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/admin/createurs">Retour à la liste</Link>
        </Button>
      </div>
    );

  const describe = (key: string) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `${key}-message` } : {});
  const roleKey = lang === "fr" ? "role" : "role_en";
  const descriptionKey = lang === "fr" ? "description" : "description_en";
  const channel = parseTwitchLogin(form.twitch_login);
  const isLive = saved?.is_live ?? false;

  return (
    <form onSubmit={submit} noValidate>
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link to="/admin/createurs">
          <ArrowLeft />
          Créateurs
        </Link>
      </Button>

      <header className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-4xl">{isNew ? "Nouveau créateur" : "Modifier le créateur"}</h1>
            {!isNew && !form.is_visible && <span className="status-chip">Masqué</span>}
          </div>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          {saved?.is_visible && (
            <Button asChild variant="outline">
              <Link to="/createurs" target="_blank" rel="noopener">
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

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Field id="handle" label="Pseudo" error={errors.handle} counter={`${form.handle.length}/${LIMITS.handle}`}>
            <input
              id="handle"
              value={form.handle}
              maxLength={LIMITS.handle}
              onChange={(e) => update("handle", e.target.value)}
              className={cn(inputClass, "h-11 font-display text-xl")}
              {...describe("handle")}
            />
          </Field>

          <Field
            id="twitch_login"
            label="Chaîne Twitch"
            hint={
              channel
                ? `Adresse publique : ${twitchUrl(channel)}`
                : "L’identifiant de la chaîne (twitch.tv/…), ou son adresse complète."
            }
            tip="Sert au bouton « Regarder sur Twitch » et au badge « En direct ». Seule la chaîne publique est nécessaire : le créateur n’a rien à autoriser."
            error={errors.twitch_login}
          >
            <input
              id="twitch_login"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="mayu_lol"
              value={form.twitch_login}
              onChange={(e) => update("twitch_login", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("twitch_login")}
            />
          </Field>

          <Field id="game" label="Jeu principal" hint="Facultatif." counter={`${form.game.length}/${LIMITS.game}`} error={errors.game}>
            <input
              id="game"
              value={form.game}
              maxLength={LIMITS.game}
              placeholder="League of Legends"
              onChange={(e) => update("game", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("game")}
            />
          </Field>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex h-8 rounded-md border border-border p-0.5" role="group" aria-label="Langue du contenu">
                {(["fr", "en"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={lang === key}
                    onClick={() => setLang(key)}
                    className="min-w-16 rounded-sm px-3 text-[11px] font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    {key === "fr" ? "Français" : "Anglais"}
                  </button>
                ))}
              </div>
              {lang === "en" && (
                <p className="text-xs text-muted-foreground">
                  Facultatif : sans version anglaise, le texte français est affiché.
                </p>
              )}
            </div>
            <Field
              id="role"
              label="Spécialité"
              hint="Facultatif : « Streamer », « Vidéaste », « Coach »… s’affiche sous le pseudo."
              error={errors.role ?? errors.role_en}
              counter={`${form[roleKey].length}/${LIMITS.role}`}
              className="mb-6"
            >
              <input
                id="role"
                value={form[roleKey]}
                maxLength={LIMITS.role}
                onChange={(e) => update(roleKey, e.target.value)}
                className={cn(inputClass, "h-10")}
                {...(errors.role || errors.role_en ? { "aria-invalid": true, "aria-describedby": "role-message" } : {})}
              />
            </Field>
            <Field
              id="description"
              label="Présentation"
              hint="Quelques phrases : ce que le créateur propose, son rythme de stream (facultatif)."
              error={errors.description ?? errors.description_en}
              counter={`${form[descriptionKey].length}/${LIMITS.description}`}
            >
              <textarea
                id="description"
                rows={5}
                value={form[descriptionKey]}
                maxLength={LIMITS.description}
                onChange={(e) => update(descriptionKey, e.target.value)}
                className={cn(inputClass, "py-2")}
                {...(errors.description || errors.description_en
                  ? { "aria-invalid": true, "aria-describedby": "description-message" }
                  : {})}
              />
            </Field>
          </div>

          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Autres réseaux</legend>
            <p className="mb-3 text-xs text-muted-foreground">
              Facultatif : un lien par réseau ; les champs vides sont ignorés. Le lien Twitch est déjà couvert par la chaîne ci-dessus.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {SOCIAL_NETWORKS.map((network) => (
                <Field key={network} id={`social-${network}`} label={SOCIAL_LABEL[network]}>
                  <input
                    id={`social-${network}`}
                    type="url"
                    inputMode="url"
                    placeholder={SOCIAL_PLACEHOLDER[network]}
                    value={form.socials[network]}
                    onChange={(e) => updateSocial(network, e.target.value)}
                    className={cn(inputClass, "h-10")}
                    {...(errors.socials ? { "aria-invalid": true, "aria-describedby": "socials-message" } : {})}
                  />
                </Field>
              ))}
            </div>
            {errors.socials && (
              <p id="socials-message" className="mt-2 text-xs text-primary">
                {errors.socials}
              </p>
            )}
          </fieldset>

          <div>
            <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Aperçu sur le site</h2>
            <p className="mb-3 text-xs text-muted-foreground">Se met à jour au fil de la saisie.</p>
            <div className="max-w-sm">
              <CreatorCard creator={previewOf(form, isLive)} />
            </div>
          </div>
        </div>

        <aside className="space-y-6 xl:border-l xl:border-border xl:pl-8">
          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Affichage</legend>
            {([[true, "Visible", "Présent sur la page Créateurs et l’accueil."], [false, "Masqué", "Conservé ici, invisible du public."]] as const).map(([value, label, help]) => (
              <label key={label} className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="visibility"
                  checked={form.is_visible === value}
                  onChange={() => update("is_visible", value)}
                  className="mt-1 size-4 accent-primary"
                />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {saved && (
            <fieldset className="space-y-3">
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-[.1em]">Statut Twitch</legend>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className={cn("status-chip", saved.twitch_tracking && "status-open")}>
                  Suivi {saved.twitch_tracking ? "actif" : "inactif"}
                </span>
                <span className={cn("status-chip", isLive && "status-open")}>{isLive ? "En direct" : "Hors ligne"}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {saved.twitch_tracking
                  ? "Twitch prévient le site au début et à la fin de chaque live : le badge se met à jour tout seul."
                  : "Le badge ne se met pas à jour tout seul : Twitch n’est pas configuré sur ce serveur, ou la chaîne n’a pas pu être abonnée."}
              </p>
              {twitchError && (
                <p role="alert" className="border border-primary/60 bg-secondary p-2 text-xs">
                  {twitchError}
                </p>
              )}
              <div className="grid gap-2">
                {!saved.twitch_tracking && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={twitchBusy}
                    onClick={() => twitchAction(adminSyncCreatorTwitch, "Suivi Twitch activé.")}
                  >
                    <RefreshCw />
                    Relancer le suivi
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  disabled={twitchBusy}
                  onClick={() =>
                    twitchAction(
                      (creatorId) => adminSetCreatorLive(creatorId, !isLive),
                      isLive ? "Créateur repassé hors ligne." : "Créateur affiché « En direct ».",
                    )
                  }
                >
                  {isLive ? "Repasser hors ligne" : "Forcer « En direct »"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                La bascule manuelle sert à tester l’affichage ou à corriger un badge resté bloqué.
                {saved.twitch_tracking && " Twitch reprend la main au prochain événement."}
              </p>
            </fieldset>
          )}

          <ImageField
            id="avatar_url"
            label="Avatar"
            hint="Lien vers une image carrée, ou importe un fichier. À défaut, les initiales du pseudo s’affichent."
            value={form.avatar_url}
            onChange={(value) => update("avatar_url", value)}
            error={errors.avatar_url}
            previewAlt="Aperçu de l’avatar"
            previewClassName="size-28 rounded-full object-cover"
            spec={IMAGE_SPECS.creatorAvatar}
          />

          <Field
            id="sort_order"
            label="Ordre"
            hint="Le plus petit nombre passe en premier (puis l’ordre alphabétique). Les créateurs en direct passent toujours devant."
            error={errors.sort_order}
          >
            <input
              id="sort_order"
              inputMode="numeric"
              value={form.sort_order}
              onChange={(e) => update("sort_order", e.target.value)}
              className={cn(inputClass, "h-10")}
              {...describe("sort_order")}
            />
          </Field>

          {!isNew && (
            <Button type="button" variant="outline" className="w-full" onClick={() => setConfirmingDelete(true)}>
              <Trash2 />
              Supprimer le créateur
            </Button>
          )}
        </aside>
      </div>

      <ConfirmDelete
        title={confirmingDelete ? form.handle : null}
        question="Supprimer ce créateur ?"
        consequence="sera supprimé définitivement, sans possibilité de le récupérer, et sa chaîne ne sera plus suivie sur Twitch. Pour le retirer seulement du site, masque-le."
        onClose={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          if (!id) return;
          await adminDeleteCreator(id);
          notify("Créateur supprimé.");
          navigate("/admin/createurs", { replace: true });
        }}
      />
    </form>
  );
}
