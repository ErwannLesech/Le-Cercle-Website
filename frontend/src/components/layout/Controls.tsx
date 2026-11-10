import { useState } from "react";
import { Link } from "react-router-dom";
import { Monitor, Moon, Sun, User } from "lucide-react";
import { FaDiscord } from "react-icons/fa6";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEME_PREFERENCES, useAuth, useI18n, useTheme, type ThemePreference } from "@/contexts/AppProviders";
import { DISCORD_URL } from "@/data/socials";
import { cn } from "@/lib/utils";

/** FR / EN : un petit sélecteur segmenté (classe `.seg` de la DA). */
export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className={cn("seg", className)} role="group" aria-label={t.language}>
      {(["fr", "en"] as const).map((lang) => (
        <button key={lang} type="button" onClick={() => setLocale(lang)} aria-pressed={locale === lang}>
          {lang === "fr" ? t.french : t.english}
        </button>
      ))}
    </div>
  );
}

const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;

/** Un clic = le thème suivant : système (par défaut) → clair → sombre → système. */
export function ThemeToggle() {
  const { themePreference, cycleTheme } = useTheme();
  const { t } = useI18n();
  const next = THEME_PREFERENCES[(THEME_PREFERENCES.indexOf(themePreference) + 1) % THEME_PREFERENCES.length];
  const label = { system: t.systemTheme, light: t.lightTheme, dark: t.darkTheme }[next];
  const Icon = THEME_ICON[themePreference];
  return (
    <button type="button" className="ico" onClick={cycleTheme} aria-label={label} title={label}>
      <Icon className="size-5" aria-hidden="true" />
    </button>
  );
}

/** Choix explicite du thème (page Compte), même présentation que le sélecteur de langue. */
export function ThemeChoice({ className }: { className?: string }) {
  const { themePreference, setThemePreference } = useTheme();
  const { t } = useI18n();
  const options = t.accountPage.themeOptions as Record<ThemePreference, string>;
  return (
    <div className={cn("seg", className)} role="group" aria-label={t.accountPage.themeLabel}>
      {THEME_PREFERENCES.map((preference) => {
        const Icon = THEME_ICON[preference];
        return (
          <button
            key={preference}
            type="button"
            onClick={() => setThemePreference(preference)}
            aria-pressed={themePreference === preference}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {options[preference]}
          </button>
        );
      })}
    </div>
  );
}

/** Avatar Discord si disponible ; repli sur les initiales (image absente ou en échec). */
export function Avatar({ user, className }: { user: { avatarUrl: string | null; initials: string }; className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={cn("av", className)}>
      {user.avatarUrl && !failed ? (
        <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        user.initials
      )}
    </span>
  );
}

export function AuthControl() {
  const { t } = useI18n();
  const { user, logout } = useAuth();

  if (!user)
    return (
      <Link to="/connexion" className="ico" aria-label={t.discordLogin} title={t.discordLogin}>
        <User className="size-5" aria-hidden="true" />
      </Link>
    );
  // `modal={false}` : un menu modal verrouille le défilement et décale la page (sur mobile, une large bande blanche
  // apparaissait à gauche à l'ouverture). Le menu se ferme au tap en dehors, sans rien bloquer.
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ico" aria-label={t.userMenu}>
          <Avatar user={user} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="acct-pop">
        <div className="am-head">
          <Avatar user={user} className="sm" />
          <div className="min-w-0">
            <b className="truncate">{user.username}</b>
            <small>{t.da.connectedWithDiscord}</small>
          </div>
        </div>
        {user.hasAdminAccess && (
          <DropdownMenuItem asChild className="acct-item">
            <Link to="/admin/actualites">{t.adminLink}</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className="acct-item">
          <Link to="/compte">{t.account}</Link>
        </DropdownMenuItem>
        {user.coachingAccess && (
          <DropdownMenuItem asChild className="acct-item">
            <Link to="/coaching/mes-seances">{t.coaching.mySessions}</Link>
          </DropdownMenuItem>
        )}
        {user.isCoach && (
          <DropdownMenuItem asChild className="acct-item">
            <Link to="/coaching/espace">{t.coaching.coachSpace}</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className="acct-item">
          <a href={DISCORD_URL} target="_blank" rel="noreferrer">
            <FaDiscord aria-hidden="true" />
            {t.circleDiscord}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="acct-item" onSelect={() => void logout()}>
          {t.logout}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
