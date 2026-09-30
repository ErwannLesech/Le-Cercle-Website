import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { BrushUnderline, Enso } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { discordLoginUrl, completeSignupUrl, fetchPendingSignup, type PendingSignup } from "@/data/auth";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

/*
  Un seul bouton, dans tous les cas (décision développeur du 2026-09-27) : la
  page ne sait pas d'avance si la personne a déjà un compte, seul Discord le
  dit. Un Discord jamais vu revient ici avec `?pending=1` : le backend a mis
  son profil de côté (`lc_pending_signup`, 10 min) et attend la confirmation
  RGPD explicite avant de créer quoi que ce soit — cf. docs/discord-classement.md
  pour le pendant côté bot, et app/api/auth.py pour le détail du parcours.
*/

export function Login() {
  const { t } = useI18n();
  const { user } = useAuth();
  usePageMeta(`${t.auth.title} — Le Cercle`, t.auth.intro);
  const [params] = useSearchParams();
  const errorCode = params.get("error");
  const pending = params.get("pending") === "1";
  const next = params.get("next");
  const errors: Record<string, string> = t.auth.errors;
  const errorMessage = errorCode ? (errors[errorCode] ?? t.auth.errors.discord_unavailable) : null;

  return (
    <main id="main-content" className="site-container grid min-h-[65svh] place-items-center py-16">
      <div className="w-full max-w-md border border-border bg-surface p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <Enso className="size-9 text-primary" />
          <div>
            <h1 className="font-display text-3xl leading-none">{t.auth.title}</h1>
            <BrushUnderline className="mt-1 h-2 w-16 text-primary" />
          </div>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">{t.auth.intro}</p>

        {user ? (
          <SignedIn username={user.username} isAdmin={user.hasAdminAccess} />
        ) : (
          <>
            {errorMessage && (
              <p role="alert" className="mt-6 border border-primary/60 bg-secondary p-3 text-sm">
                {errorMessage}
              </p>
            )}
            {pending ? <ConfirmSignup /> : <StartLogin next={next} />}
          </>
        )}
      </div>
    </main>
  );
}

function SignedIn({ username, isAdmin }: { username: string; isAdmin: boolean }) {
  const { t } = useI18n();
  return (
    <div className="mt-8">
      <p className="text-sm">
        {t.auth.signedInAs} <strong>{username}</strong>.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/compte">{t.account}</Link>
        </Button>
        {isAdmin && (
          <Button asChild variant="outline">
            <Link to="/admin">{t.adminLink}</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Le seul geste à faire tant qu'on ne sait pas si un compte existe déjà. */
function StartLogin({ next }: { next: string | null }) {
  const { t } = useI18n();
  return (
    <>
      <p className="mt-6 text-sm">{t.auth.copy}</p>
      <Button className="mt-6 h-11 w-full" onClick={() => window.location.assign(discordLoginUrl(next))}>
        <FaDiscord aria-hidden="true" />
        {t.auth.continueWithDiscord}
      </Button>
      <p className="mt-3 text-xs text-muted-foreground">{t.auth.newAccountNote}</p>
    </>
  );
}

/** Discord jamais vu : la personne confirme (RGPD) avant que le compte existe. */
function ConfirmSignup() {
  const { t } = useI18n();
  const { data, error, loading } = useAsync(fetchPendingSignup, []);
  const [accepted, setAccepted] = useState(false);

  if (loading) return <p className="mt-6 text-sm text-muted-foreground">{t.loading}</p>;
  if (error || !data) return <ExpiredPending />;
  return <ConfirmSignupForm profile={data} accepted={accepted} onAcceptedChange={setAccepted} />;
}

function ExpiredPending() {
  const { t } = useI18n();
  return (
    <div className="mt-6">
      <p className="text-sm text-muted-foreground">{t.auth.pending.expired}</p>
      <Button className="mt-4" variant="outline" onClick={() => window.location.assign("/connexion")}>
        {t.auth.pending.restart}
      </Button>
    </div>
  );
}

function ConfirmSignupForm({
  profile,
  accepted,
  onAcceptedChange,
}: {
  profile: PendingSignup;
  accepted: boolean;
  onAcceptedChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-6">
      <div className="flex items-center gap-3">
        <Avatar profile={profile} />
        <p className="text-sm">
          {t.auth.pending.greeting.replace("%s", profile.display_name)}
          <br />
          <span className="text-muted-foreground">{t.auth.pending.intro}</span>
        </p>
      </div>

      <div className="mt-5 space-y-4 text-sm">
        <div className="border-l-2 border-primary pl-3">
          <p className="text-xs font-semibold uppercase tracking-[.12em]">{t.auth.collected}</p>
          <ul className="mt-2 list-disc pl-4 text-muted-foreground">
            {t.auth.collectedList.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">{t.auth.notCollected}</p>
        </div>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => onAcceptedChange(event.target.checked)}
            className="mt-1 size-4 shrink-0 accent-primary"
          />
          <span className="text-muted-foreground">{t.auth.consent}</span>
        </label>
      </div>

      <Button
        className="mt-6 h-11 w-full"
        disabled={!accepted}
        onClick={() => window.location.assign(completeSignupUrl)}
      >
        {t.auth.pending.create}
      </Button>
    </div>
  );
}

function Avatar({ profile }: { profile: PendingSignup }) {
  const [failed, setFailed] = useState(false);
  if (profile.avatar_url && !failed)
    return (
      <img
        src={profile.avatar_url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="size-10 shrink-0 rounded-full object-cover"
      />
    );
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary font-display text-sm">
      {profile.display_name.slice(0, 2).toUpperCase()}
    </span>
  );
}
