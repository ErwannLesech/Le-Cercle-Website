import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline, Enso } from "@/components/ink/Ink";
import { MyProfileForm } from "@/components/account/MyProfileForm";
import { MyStoryForm } from "@/components/account/MyStoryForm";
import { AccountRow } from "@/components/teams/PlayerPanel";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { Flag } from "@/components/teams/Flag";
import { LanguageToggle, ThemeChoice } from "@/components/layout/Controls";
import { Button } from "@/components/ui/button";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import type { RiotAccount } from "@/data/riot";
import {
  fetchMyPlayer,
  linkMyAccount,
  SELF_POSITIONS,
  unlinkMyAccount,
  updateMyPosition,
  type Player,
} from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

/*
  Onglet Compte (DAT §4.1.2, jusqu'ici pas construit) : identité, préférences,
  et un récap du profil joueur — retrouvé par le même identifiant Discord que
  le bot du classement (`/api/players/me`, cf. CLAUDE.md contrainte n°9 et
  docs/discord-classement.md).

  Décision développeur du 2026-09-27, à valider avec le client (écart à la
  décision du 2026-09-27 sur cette même page) : lier ou délier un compte Riot
  n'est plus réservé au bot Discord — un formulaire et un bouton corbeille
  font ici la même chose que `/lier` et `/delier`, la fiche joueur restant la
  même donnée des deux côtés (`riot_accounts.source = 'site'`, même plafond
  partagé avec le bot, cf. `riot_accounts.count_self_service`).
*/

/** « Pseudo#EUW » : mêmes règles que Riot (vérifié à nouveau par le serveur). */
const RIOT_ID = /^[^#\s][^#]{1,14}[^#\s]#[A-Za-z0-9]{2,5}$/;

export function Account() {
  const { t } = useI18n();
  const { user, authReady, logout } = useAuth();
  usePageMeta(`${t.account} — Le Cercle`);

  if (!authReady)
    return (
      <main id="main-content" className="site-container py-24 text-center text-sm text-muted-foreground" role="status">
        {t.loading}
      </main>
    );
  if (!user) return <Navigate to="/connexion?next=/compte" replace />;

  return (
    <main id="main-content" className="site-container max-w-3xl py-16">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Portrait avatarUrl={user.avatarUrl} initials={user.initials} />
          <div>
            <h1 className="font-display text-3xl leading-none">{user.username}</h1>
            <BrushUnderline className="mt-1.5 h-2 w-16 text-primary" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {user.hasAdminAccess && (
            <Button asChild variant="outline" size="sm">
              <Link to="/admin">{t.adminLink}</Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            {t.logout}
          </Button>
        </div>
      </header>

      <section className="mt-10 border-t border-border pt-8">
        <h2 className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">
          {t.accountPage.prefsTitle}
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <LanguageToggle />
          <ThemeChoice />
        </div>
      </section>

      <section className="mt-10 border-t border-border pt-8">
        <h2 className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">
          {t.accountPage.playerTitle}
        </h2>
        <MyPlayer />
      </section>
    </main>
  );
}

function Portrait({ avatarUrl, initials }: { avatarUrl: string | null; initials: string }) {
  const [failed, setFailed] = useState(false);
  if (avatarUrl && !failed)
    return (
      <img
        src={avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="size-14 shrink-0 rounded-full object-cover"
      />
    );
  return (
    <span className="grid size-14 shrink-0 place-items-center rounded-full bg-secondary font-display text-lg">
      {initials}
    </span>
  );
}

/**
 * Le rôle de jeu (top, jungle…) : une fiche créée par le bot ou le site n'en a pas
 * (« staff » par défaut), on le déclare ici. Enregistré dès le choix. Un poste de staff
 * posé par l'administration (coach, manager, analyste) n'est pas modifiable.
 */
function RoleField({ player, onSaved }: { player: Player; onSaved: (player: Player) => void }) {
  const { t } = useI18n();
  const { notify } = useToast();
  const [saving, setSaving] = useState(false);
  const text = t.accountPage.role;
  const locked = ["coach", "manager", "analyst"].includes(player.position);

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
    <div className="mt-5">
      <span id="my-role" className="text-xs font-semibold uppercase tracking-[.1em]">
        {text.label}
      </span>
      {locked ? (
        <p className="mt-1.5 text-sm">
          {positionLabel(player.position, t.teams.positions)}
          <span className="ml-2 text-xs text-muted-foreground">{text.locked}</span>
        </p>
      ) : (
        <div role="radiogroup" aria-labelledby="my-role" className="mt-2 flex flex-wrap gap-1.5">
          {SELF_POSITIONS.map((position) => (
            <button
              key={position}
              type="button"
              role="radio"
              aria-checked={player.position === position}
              disabled={saving}
              onClick={() => void choose(position)}
              className="h-8 rounded-full border border-border px-3.5 text-sm text-muted-foreground transition-colors hover:border-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 aria-checked:border-foreground aria-checked:bg-foreground aria-checked:text-background"
            >
              {positionLabel(position, t.teams.positions)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MyPlayer() {
  const { t } = useI18n();
  const { notify } = useToast();
  const { data, loading, reload } = useAsync(fetchMyPlayer, []);
  const [player, setPlayer] = useState<Player | null>(null);
  useEffect(() => setPlayer(data), [data]);

  const [riotId, setRiotId] = useState("");
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<RiotAccount | null>(null);

  if (loading && !player)
    return (
      <div className="mt-4 h-24 animate-pulse border border-border bg-surface" role="status" aria-label={t.loading} />
    );

  const submitLink = async (event: FormEvent) => {
    event.preventDefault();
    const value = riotId.trim();
    if (!RIOT_ID.test(value)) {
      setLinkError(t.accountPage.linkAccount.invalid);
      return;
    }
    setLinkError(null);
    setLinking(true);
    try {
      const updated = await linkMyAccount(value);
      setPlayer(updated);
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

  const linkForm = (
    <form onSubmit={submitLink} className="mt-5 flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <label htmlFor="riot-id" className="text-xs font-semibold uppercase tracking-[.1em]">
          {t.accountPage.linkAccount.label}
        </label>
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
          className={cn(inputClass, "mt-1.5 h-10")}
          aria-invalid={linkError ? true : undefined}
          aria-describedby="riot-id-message"
        />
      </div>
      <Button type="submit" disabled={linking || !riotId.trim()}>
        {linking ? t.accountPage.linkAccount.linking : t.accountPage.linkAccount.cta}
      </Button>
      <p
        id="riot-id-message"
        role={linkError ? "alert" : undefined}
        className={cn("basis-full text-xs", linkError ? "text-primary" : "text-muted-foreground")}
      >
        {linkError ?? t.accountPage.linkAccount.hint}
      </p>
    </form>
  );

  if (!player)
    return (
      <div className="mt-4 border border-border bg-surface p-6">
        <Enso className="size-8 text-primary" />
        <p className="mt-3 font-display text-xl">{t.accountPage.noPlayer.title}</p>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">{t.accountPage.noPlayer.body}</p>
        {linkForm}
        <Button asChild variant="outline" className="mt-4">
          <Link to="/classement">
            {t.accountPage.noPlayer.cta}
            <ArrowUpRight />
          </Link>
        </Button>
      </div>
    );

  const identity = [positionLabel(player.position, t.teams.positions), player.team_name].filter(Boolean).join(" · ");

  return (
    <div className="mt-4 border border-border bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="font-display text-2xl leading-none">{player.handle}</span>
          <Flag country={player.country} className="h-4 w-auto rounded-[2px]" />
        </div>
        <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
          {player.team_name ? identity : t.accountPage.noTeam}
        </span>
      </div>

      <MyProfileForm player={player} onSaved={setPlayer} />

      <RoleField player={player} onSaved={setPlayer} />

      {player.accounts.length > 0 ? (
        <ul className="mt-5 grid gap-3">
          {player.accounts.map((account) => (
            <AccountRow key={account.id} account={account} onRemove={() => setToRemove(account)} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{t.accountPage.noPlayer.body}</p>
      )}

      {linkForm}

      <p className="mt-5 text-xs text-muted-foreground">{t.accountPage.discordHint}</p>

      <MyStoryForm player={player} onSaved={setPlayer} />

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
    </div>
  );
}
