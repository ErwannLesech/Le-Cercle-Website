import { useState } from "react";
import { useParams } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { authorizeGuardian, fetchGuardian, formatDateTime, type GuardianInfo } from "@/data/coaching";
import { ApiError } from "@/data/http";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

/*
  Page ouverte depuis l'e-mail envoyé au représentant légal d'un élève mineur. Sans compte : le lien
  est personnel et secret. L'accord n'est donné que par un clic explicite (jamais par la simple
  ouverture du lien, que certains antivirus ou aperçus de messagerie suivent tout seuls).
*/
export function CoachingGuardian() {
  const { token = "" } = useParams();
  const { t, locale } = useI18n();
  const copy = t.coaching.guardian;
  usePageMeta(`${copy.title} - Le Cercle`, undefined, { noindex: true });
  const { data, error, loading } = useAsync(() => fetchGuardian(token), [token]);
  const [done, setDone] = useState<GuardianInfo | null>(null);
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);

  const authorize = async () => {
    setWorking(true);
    setFailed(false);
    try {
      setDone(await authorizeGuardian(token));
    } catch {
      setFailed(true);
    } finally {
      setWorking(false);
    }
  };

  const info = done ?? data;
  return (
    <main id="main-content" className="wrap co-guardian-page">
      <div className="card" aria-live="polite">
        <h1>{copy.title}</h1>
        {loading && <p role="status">{t.loading}</p>}
        {error instanceof ApiError && error.status === 410 && (
          <p role="alert">{copy.expired}</p>
        )}
        {error && !(error instanceof ApiError && error.status === 410) && <p role="alert">{copy.notFound}</p>}
        {info && (
          <>
            <p>{copy.intro.replace("%s", info.student_name)}</p>
            {info.sessions.length > 0 && (
              <div>
                <b>{copy.sessions}</b>
                <ul>
                  {info.sessions.map((session) => (
                    <li key={session.starts_at + session.coach_name}>
                      {session.coach_name} · {session.offer_title} · {formatDateTime(session.starts_at, locale)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p>{copy.rules}</p>
            {info.already_authorized ? (
              <p>
                <b>{copy.done}</b> {copy.doneCopy.replace("%s", info.student_name)}
              </p>
            ) : (
              <button type="button" className="btn btn-accent" disabled={working} onClick={authorize}>
                {working ? copy.working : copy.authorize}
              </button>
            )}
            {failed && <p className="co-error">{copy.error}</p>}
          </>
        )}
      </div>
    </main>
  );
}
