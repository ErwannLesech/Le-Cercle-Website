import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { BrushUnderline, Enso } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { useAuth, useI18n } from "@/contexts/AppProviders";
import { discordLoginUrl } from "@/data/auth";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

type Mode = "login" | "signup";

export function Login() {
  const { t } = useI18n();
  const { user } = useAuth();
  usePageMeta(`${t.auth.title} — Le Cercle`, t.auth.intro);
  const [params] = useSearchParams();
  const errorCode = params.get("error");
  const next = params.get("next");
  const errors: Record<string, string> = t.auth.errors;
  const errorMessage = errorCode ? (errors[errorCode] ?? t.auth.errors.discord_unavailable) : null;

  // Une personne sans compte est renvoyée ici avec « no_account » : on lui propose la création.
  const [mode, setMode] = useState<Mode>(errorCode === "no_account" ? "signup" : "login");
  const [accepted, setAccepted] = useState(false);
  const canContinue = mode === "login" || accepted;

  const tabs: { key: Mode; label: string }[] = [
    { key: "login", label: t.auth.tabLogin },
    { key: "signup", label: t.auth.tabSignup },
  ];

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
          <div className="mt-8">
            <p className="text-sm">
              {t.auth.signedInAs} <strong>{user.username}</strong>.
            </p>
            <Button asChild className="mt-4">
              <Link to={user.isAdmin ? "/admin" : "/"}>{user.isAdmin ? t.adminLink : t.backHome}</Link>
            </Button>
          </div>
        ) : (
          <>
            {errorMessage && (
              <p role="alert" className="mt-6 border border-primary/60 bg-secondary p-3 text-sm">
                {errorMessage}
              </p>
            )}

            <div className="mt-6 grid grid-cols-2 rounded-md border border-border p-0.5" role="group">
              {tabs.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={mode === key}
                  onClick={() => setMode(key)}
                  className={cn(
                    "h-8 rounded-sm text-xs font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    "aria-pressed:bg-foreground aria-pressed:text-background",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <p className="mt-5 text-sm">{mode === "login" ? t.auth.loginCopy : t.auth.signupCopy}</p>

            {mode === "signup" && (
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
                    onChange={(event) => setAccepted(event.target.checked)}
                    className="mt-1 size-4 shrink-0 accent-primary"
                  />
                  <span className="text-muted-foreground">{t.auth.consent}</span>
                </label>
              </div>
            )}

            <Button
              className="mt-6 h-11 w-full"
              disabled={!canContinue}
              onClick={() => window.location.assign(discordLoginUrl(mode, next))}
            >
              <FaDiscord aria-hidden="true" />
              {mode === "login" ? t.auth.continueLogin : t.auth.continueSignup}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
