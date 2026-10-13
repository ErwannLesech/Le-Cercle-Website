import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { inputClass } from "@/components/admin/Field";
import { MyProfileForm } from "@/components/account/MyProfileForm";
import { MyStoryForm } from "@/components/account/MyStoryForm";
import { PageHero } from "@/components/da/PageHero";
import { AccountScene } from "@/components/da/scenes";
import { FicheCard } from "@/components/fiche/FicheCard";
import { RIOT_SECTION_HASH } from "@/components/ladder/LinkAccountPrompt";
import { useToast } from "@/components/feedback/Toast";
import { Avatar, LanguageToggle, ThemeChoice } from "@/components/layout/Controls";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { Flag } from "@/components/teams/Flag";
import { AccountRow } from "@/components/teams/AccountRow";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import type { RiotAccount } from "@/data/riot";
import {
  ADMIN_SET_POSITIONS,
  fetchMyPlayer,
  linkMyAccount,
  SELF_POSITIONS,
  unlinkMyAccount,
  updateMyPosition,
  type MyPlayer,
  type Player,
  type PlayerStoryInput,
  type Team,
} from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { toFiche } from "@/lib/fiche";
import { findEntry, loadDirectory } from "@/lib/playerDirectory";
import { cn } from "@/lib/utils";

/*
  Page Compte (DA « Saison 1 ») : identité, préférences, profil joueur retrouvé par le même identifiant Discord que le
  bot du classement (`/api/players/me`, cf. CLAUDE.md contrainte n°9 et docs/discord-classement.md). La DA ajoute
  un aperçu en direct de la fiche publique, qui réutilise le même modèle (`toFiche`) que la modale du site.

  Décision développeur du 2026-09-27, à valider avec le client : lier ou délier un compte Riot n'est plus réservé au bot
  Discord - un formulaire et un bouton corbeille font ici la même chose que `/lier` et `/delier`, la fiche joueur
  restant la même donnée des deux côtés (`riot_accounts.source = 'site'`, même plafond partagé avec le bot, cf.
  `riot_accounts.count_self_service`).
*/

/** « Pseudo#EUW » : mêmes règles que Riot (vérifié à nouveau par le serveur). */
const RIOT_ID = /^[^#\s][^#]{1,14}[^#\s]#[A-Za-z0-9]{2,5}$/;

export function Account() {
  const { t } = useI18n();
  const { user, authReady } = useAuth();
  const { hash } = useLocation();
  usePageMeta(`${t.account} - Le Cercle`, undefined, { noindex: true });
  const root = useRef<HTMLElement>(null);
  usePageMotion(root);

  if (!authReady)
    return (
      <main id="main-content" className="wrap login-page" role="status">
        <p className="notice">{t.loading}</p>
      </main>
    );
  // L'ancre (ex. #comptes-riot) survit à la connexion : le backend la renvoie telle quelle dans `next`.
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent(`/compte${hash}`)}`} replace />;

  const copy = t.da.heroes.account;
  return (
    <main id="main-content" ref={root}>
      <PageHero
        compact
        scene={<AccountScene />}
        breadcrumb={copy.title}
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
      />
      <section className="psec wrap">
        <AccountBody />
      </section>
    </main>
  );
}

/**
 * Le rôle de jeu (top, jungle…) : une fiche créée par le bot ou le site n'en a pas, on le déclare ici, d'un clic sur une
 * pastille (enregistré dès le choix, sans texte d'aide - décision du 2026-09-30). Un poste de staff posé par
 * l'administration (coach, manager, analyste, styliste, community manager) n'est pas modifiable.
 */
function RoleField({ player, onSaved }: { player: MyPlayer; onSaved: (player: MyPlayer) => void }) {
  const { t } = useI18n();
  const { notify } = useToast();
  const [saving, setSaving] = useState(false);
  const text = t.accountPage.role;
  const locked = (ADMIN_SET_POSITIONS as string[]).includes(player.position);

  const choose = async (value: (typeof SELF_POSITIONS)[number]) => {
    if (value === player.position) return;
    setSaving(true);
    try {
      onSaved(await updateMyPosition(value));
      notify(text.saved);
    } catch {
      notify(text.failed, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="acc-field">
      <span id="my-role" className="acc-label">
        {text.label}
      </span>
      {locked ? (
        <p className="acc-locked">
          {positionLabel(player.position, t.teams.positions)}
          <span>{text.locked}</span>
        </p>
      ) : (
        <div role="radiogroup" aria-labelledby="my-role" className="filters acc-roles">
          {SELF_POSITIONS.map((position) => (
            <button
              key={position}
              type="button"
              role="radio"
              className="chip"
              aria-checked={player.position === position}
              aria-pressed={player.position === position}
              disabled={saving}
              onClick={() => void choose(position)}
            >
              {positionLabel(position, t.teams.positions)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Formulaire « Lier ce compte » : le Riot ID est vérifié par le serveur auprès de Riot. */
function LinkAccountForm({ onLinked }: { onLinked: (player: MyPlayer) => void }) {
  const { t } = useI18n();
  const { notify } = useToast();
  const [riotId, setRiotId] = useState("");
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = riotId.trim();
    if (!RIOT_ID.test(value)) {
      setLinkError(t.accountPage.linkAccount.invalid);
      return;
    }
    setLinkError(null);
    setLinking(true);
    try {
      onLinked(await linkMyAccount(value));
      setRiotId("");
      notify(t.accountPage.linkAccount.success);
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status : null;
      setLinkError(
        status === 404
          ? t.accountPage.linkAccount.notFound
          : status === 409
            ? t.accountPage.linkAccount.conflict
            : t.accountPage.linkAccount.failed,
      );
    } finally {
      setLinking(false);
    }
  };

  return (
    <form onSubmit={submit} className="riot-add" noValidate>
      <div className="acc-field">
        <label htmlFor="riot-id">{t.accountPage.linkAccount.label}</label>
        <input
          id="riot-id"
          value={riotId}
          maxLength={32}
          placeholder={t.accountPage.linkAccount.placeholder}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setRiotId(event.target.value);
            setLinkError(null);
          }}
          className={cn(inputClass, "h-11")}
          aria-invalid={linkError ? true : undefined}
          aria-describedby="riot-id-message"
        />
      </div>
      <button type="submit" className="btn btn-ghost" disabled={linking || !riotId.trim()}>
        {linking ? t.accountPage.linkAccount.linking : t.accountPage.linkAccount.cta}
      </button>
      <p id="riot-id-message" role={linkError ? "alert" : undefined} className={cn("hint basis-full", linkError && "is-error")}>
        {linkError ?? t.accountPage.linkAccount.hint}
      </p>
    </form>
  );
}

/** Fiche avec le brouillon du récit appliqué, pour l'aperçu en direct. */
function withDraft<T extends Player>(player: T, draft: PlayerStoryInput | null): T {
  if (!draft) return player;
  return {
    ...player,
    description: draft.description,
    description_en: draft.description_en,
    quote: draft.quote,
    quote_en: draft.quote_en,
    highlight: draft.highlight,
    highlight_en: draft.highlight_en,
    arrival: draft.arrival,
    arrival_en: draft.arrival_en,
    signature_champions: draft.signature_champions.map(
      (label) => player.signature_champions.find((champion) => champion.label === label) ?? { label, icon_url: null },
    ),
    socials: draft.socials,
  };
}

function AccountBody() {
  const { t, locale } = useI18n();
  const { user, logout } = useAuth();
  const { data, loading, reload } = useAsync(fetchMyPlayer, []);
  const [player, setPlayer] = useState<MyPlayer | null>(null);
  const [draft, setDraft] = useState<PlayerStoryInput | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [toRemove, setToRemove] = useState<RiotAccount | null>(null);
  const [highlightRiot, setHighlightRiot] = useState(false);
  const { hash } = useLocation();
  const handledHash = useRef(false);
  useEffect(() => setPlayer(data), [data]);

  // Arrivée depuis le classement (« Lier mon compte Riot ») : la section des comptes Riot est rendue une fois le
  // profil chargé, on la ramène alors au centre, on met le focus sur le champ et on la signale un instant.
  useEffect(() => {
    if (hash !== `#${RIOT_SECTION_HASH}` || loading || (data && !player) || handledHash.current) return;
    const section = document.getElementById(RIOT_SECTION_HASH);
    if (!section) return;
    handledHash.current = true;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
    document.getElementById("riot-id")?.focus({ preventScroll: true });
    setHighlightRiot(true);
  }, [hash, loading, data, player]);

  useEffect(() => {
    if (!highlightRiot) return;
    const timer = window.setTimeout(() => setHighlightRiot(false), 3500);
    return () => window.clearTimeout(timer);
  }, [highlightRiot]);

  // La couleur et le logo de l'équipe viennent de l'annuaire public (la fiche joueur n'en porte que le nom).
  const handle = player?.handle;
  useEffect(() => {
    if (!handle) return;
    let active = true;
    loadDirectory().then(
      (entries) => active && setTeam(findEntry(entries, handle)?.team ?? null),
      () => active && setTeam(null),
    );
    return () => {
      active = false;
    };
  }, [handle, player?.team_name]);

  const fiche = useMemo(
    () =>
      player
        ? toFiche(withDraft(player, draft), team, locale, { positions: t.teams.positions, tiers: t.teams.tiers })
        : null,
    [player, draft, team, locale, t.teams.positions, t.teams.tiers],
  );

  if (!user) return null;
  const identity = player ? [positionLabel(player.position, t.teams.positions), player.team_name].filter(Boolean).join(" · ") : "";

  return (
    <>
      <header className="acc-id">
        <Avatar user={user} className="lg" />
        <div className="min-w-0">
          <h2 className="display">{user.username}</h2>
          <p>{t.da.connectedWithDiscord}</p>
        </div>
        <div className="acc-id-actions">
          {user.canContribute && (
            <Link className="btn btn-ghost" to="/contribuer">
              {t.news.mine}
            </Link>
          )}
          {user.hasAdminAccess && (
            <Link className="btn btn-ghost" to="/admin">
              {t.adminLink}
            </Link>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
            {t.logout}
          </button>
        </div>
      </header>

      <div className="acc-grid">
        <div className="acc-form">
          <fieldset>
            <legend>{t.accountPage.prefsTitle}</legend>
            <div className="acc-prefs">
              <LanguageToggle />
              <ThemeChoice />
            </div>
          </fieldset>

          {loading && !player && <div className="skeleton-block" role="status" aria-label={t.loading} />}

          {!loading && !player && (
            <fieldset id={RIOT_SECTION_HASH} className={cn(highlightRiot && "is-targeted")}>
              <legend>{t.accountPage.playerTitle}</legend>
              <p className="acc-noplayer-title">{t.accountPage.noPlayer.title}</p>
              <p className="hint">{t.accountPage.noPlayer.body}</p>
              <LinkAccountForm onLinked={setPlayer} />
              <div>
                <Link className="btn btn-ghost" to="/classement">
                  {t.accountPage.noPlayer.cta}
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
            </fieldset>
          )}

          {player && (
            <>
              {/* Fiche verrouillée par la modération : tout le reste de la colonne est en lecture seule
                  (`fieldset disabled` désactive d'un coup champs, boutons et corbeilles), le serveur refuse
                  de toute façon les écritures. */}
              {player.is_locked && (
                <div className="acc-lock" role="status">
                  <strong>{t.accountPage.lockedNotice.title}</strong>
                  <p>{t.accountPage.lockedNotice.body}</p>
                </div>
              )}
              <fieldset disabled={player.is_locked}>
                <legend>{t.accountPage.playerTitle}</legend>
                <div className="acc-handle">
                  <span className="display">{player.handle}</span>
                  <Flag country={player.country} className="h-4 w-auto rounded-[2px]" />
                  <small>{player.team_name ? identity : t.accountPage.noTeam}</small>
                </div>
                <MyProfileForm player={player} onSaved={setPlayer} />
                <RoleField player={player} onSaved={setPlayer} />
              </fieldset>

              <fieldset id={RIOT_SECTION_HASH} disabled={player.is_locked} className={cn(highlightRiot && "is-targeted")}>
                <legend>{t.teams.accountsTitle}</legend>
                {player.accounts.length > 0 ? (
                  <ul className="acc-accounts">
                    {player.accounts.map((account) => (
                      <AccountRow key={account.id} account={account} onRemove={() => setToRemove(account)} />
                    ))}
                  </ul>
                ) : (
                  <p className="hint">{t.accountPage.noPlayer.body}</p>
                )}
                <LinkAccountForm onLinked={setPlayer} />
                <p className="hint">{t.accountPage.discordHint}</p>
              </fieldset>

              <fieldset disabled={player.is_locked}>
                <legend>{t.accountPage.story.title}</legend>
                <MyStoryForm player={player} onSaved={setPlayer} onDraft={setDraft} />
              </fieldset>
            </>
          )}
        </div>

        {fiche && (
          <aside className="acc-prev" aria-label={t.da.fiche.preview}>
            <p className="rk-label">{t.da.fiche.preview}</p>
            <FicheCard fiche={fiche} />
          </aside>
        )}
      </div>

      <ConfirmDelete
        title={toRemove?.riot_id ?? null}
        question={t.accountPage.removeConfirm.question}
        consequence={t.accountPage.removeConfirm.consequence}
        onClose={() => setToRemove(null)}
        onConfirm={async () => {
          if (!toRemove) return;
          await unlinkMyAccount(toRemove.id);
          reload();
        }}
      />
    </>
  );
}
