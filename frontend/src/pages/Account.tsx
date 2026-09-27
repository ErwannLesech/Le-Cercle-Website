import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { BrushUnderline, Enso } from "@/components/ink/Ink";
import { AccountRow } from "@/components/teams/PlayerPanel";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { Flag } from "@/components/teams/Flag";
import { LanguageToggle, ThemeToggle } from "@/components/layout/Controls";
import { Button } from "@/components/ui/button";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { fetchMyPlayer } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

/*
  Onglet Compte (DAT §4.1.2, jusqu'ici pas construit) : identité, préférences,
  et un récap du profil joueur — retrouvé par le même identifiant Discord que
  le bot du classement (`/api/players/me`, cf. CLAUDE.md contrainte n°9 et
  docs/discord-classement.md). Lier/délier un compte Riot reste l'affaire du
  bot Discord : cette page ne fait que montrer où on en est, sans dupliquer ce
  formulaire sur le site.
*/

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
          {user.isAdmin && (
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
          <ThemeToggle />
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

function MyPlayer() {
  const { t } = useI18n();
  const { data: player, loading } = useAsync(fetchMyPlayer, []);

  if (loading)
    return (
      <div className="mt-4 h-24 animate-pulse border border-border bg-surface" role="status" aria-label={t.loading} />
    );

  if (!player)
    return (
      <div className="mt-4 border border-border bg-surface p-6">
        <Enso className="size-8 text-primary" />
        <p className="mt-3 font-display text-xl">{t.accountPage.noPlayer.title}</p>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">{t.accountPage.noPlayer.body}</p>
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

      {player.accounts.length > 0 ? (
        <ul className="mt-5 grid gap-3">
          {player.accounts.map((account) => (
            <AccountRow key={account.id} account={account} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{t.accountPage.noPlayer.body}</p>
      )}

      <p className="mt-5 text-xs text-muted-foreground">{t.accountPage.discordHint}</p>
    </div>
  );
}
