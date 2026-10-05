import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { LOGO_INK } from "@/components/brand/Logo";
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
  usePageMeta(`${t.auth.title} — Le Cercle`, t.auth.intro, { noindex: true });
  const [params] = useSearchParams();
  const errorCode = params.get("error");
  const pending = params.get("pending") === "1";
  const next = params.get("next");
  const errors: Record<string, string> = t.auth.errors;
  const errorMessage = errorCode ? (errors[errorCode] ?? t.auth.errors.discord_unavailable) : null;

  return (
    <main id="main-content" className="login-page wrap">
      <div className="md-card">
        <img className="md-logo ink" src={LOGO_INK} alt="" />
        <h1 className="md-title">{t.auth.title}</h1>
        <p className="md-lede">{t.auth.intro}</p>

        {user ? (
          <SignedIn username={user.username} isAdmin={user.hasAdminAccess} />
        ) : (
          <>
            {errorMessage && (
              <p role="alert" className="form-alert">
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
    <div className="md-actions">
      <p className="md-txt">
        {t.auth.signedInAs} <strong>{username}</strong>.
      </p>
      <div className="md-buttons">
        <Link className="btn btn-ink" to="/compte">
          {t.account}
        </Link>
        {isAdmin && (
          <Link className="btn btn-ghost" to="/admin">
            {t.adminLink}
          </Link>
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
      <p className="md-txt">{t.auth.copy}</p>
      <button type="button" className="btn btn-discord" onClick={() => window.location.assign(discordLoginUrl(next))}>
        <FaDiscord aria-hidden="true" className="size-5" />
        {t.auth.continueWithDiscord}
      </button>
      <p className="md-note">{t.auth.newAccountNote}</p>
    </>
  );
}

/** Discord jamais vu : la personne confirme (RGPD) avant que le compte existe. */
function ConfirmSignup() {
  const { t } = useI18n();
  const { data, error, loading } = useAsync(fetchPendingSignup, []);
  const [accepted, setAccepted] = useState(false);

  if (loading) return <p className="md-txt">{t.loading}</p>;
  if (error || !data) return <ExpiredPending />;
  return <ConfirmSignupForm profile={data} accepted={accepted} onAcceptedChange={setAccepted} />;
}

function ExpiredPending() {
  const { t } = useI18n();
  return (
    <div className="md-actions">
      <p className="md-txt">{t.auth.pending.expired}</p>
      <button type="button" className="btn btn-ghost" onClick={() => window.location.assign("/connexion")}>
        {t.auth.pending.restart}
      </button>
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
    <div className="md-actions md-confirm">
      <div className="md-who">
        <Avatar profile={profile} />
        <p>
          {t.auth.pending.greeting.replace("%s", profile.display_name)}
          <br />
          <span className="md-txt">{t.auth.pending.intro}</span>
        </p>
      </div>

      <div className="md-collected">
        <p className="eyebrow">{t.auth.collected}</p>
        <ul className="md-perm">
          {t.auth.collectedList.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="md-note">{t.auth.notCollected}</p>
      </div>
      <label className="consent">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(event) => onAcceptedChange(event.target.checked)}
          className="accent-primary"
        />
        <span>{t.auth.consent}</span>
      </label>

      <button
        type="button"
        className="btn btn-ink md-wide"
        disabled={!accepted}
        onClick={() => window.location.assign(completeSignupUrl)}
      >
        {t.auth.pending.create}
      </button>
    </div>
  );
}

function Avatar({ profile }: { profile: PendingSignup }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="av sm">
      {profile.avatar_url && !failed ? (
        <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        profile.display_name.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
