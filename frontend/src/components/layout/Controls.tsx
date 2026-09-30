import { useState } from "react";
import { Link } from "react-router-dom";
import { Monitor, Moon, Sun } from "lucide-react";
import { FaDiscord } from "react-icons/fa6";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEME_PREFERENCES, useAuth, useI18n, useTheme, type ThemePreference } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";

export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div className={cn("flex h-8 rounded-md border border-border p-0.5", className)} role="group" aria-label={t.language}>
      {(["fr", "en"] as const).map((lang) => (
        <button
          key={lang}
          type="button"
          onClick={() => setLocale(lang)}
          aria-pressed={locale === lang}
          className="min-w-8 rounded-sm px-1.5 text-[11px] font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
        >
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
    <Button variant="ghost" size="icon" onClick={cycleTheme} aria-label={label} title={label} className="size-9">
      <Icon />
    </Button>
  );
}

/** Choix explicite du thème (page Compte), même présentation que le sélecteur de langue. */
export function ThemeChoice({ className }: { className?: string }) {
  const { themePreference, setThemePreference } = useTheme();
  const { t } = useI18n();
  const options = t.accountPage.themeOptions as Record<ThemePreference, string>;
  return (
    <div className={cn("flex h-8 rounded-md border border-border p-0.5", className)} role="group" aria-label={t.accountPage.themeLabel}>
      {THEME_PREFERENCES.map((preference) => {
        const Icon = THEME_ICON[preference];
        return (
          <button
            key={preference}
            type="button"
            onClick={() => setThemePreference(preference)}
            aria-pressed={themePreference === preference}
            className="inline-flex items-center gap-1.5 rounded-sm px-2 text-[11px] font-semibold text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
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
function Avatar({ user, className }: { user: { avatarUrl: string | null; initials: string }; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (user.avatarUrl && !failed)
    return (
      <img
        src={user.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn("rounded-full object-cover", className)}
      />
    );
  return (
    <span className={cn("grid place-items-center rounded-full bg-secondary font-bold", className)}>
      {user.initials}
    </span>
  );
}

export function AuthControl({ mobile = false }: { mobile?: boolean }) {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  if (!user)
    return (
      <Button asChild variant="outline" className={cn("h-9 border-border bg-transparent", mobile && "size-9 px-0")}>
        <Link to="/connexion">
          <FaDiscord aria-hidden="true" />
          <span className={mobile ? "sr-only" : "hidden min-[1024px]:inline min-[1280px]:hidden"}>{t.discordShort}</span>
          <span className={mobile ? "sr-only" : "hidden min-[1280px]:inline"}>{t.discordLogin}</span>
        </Link>
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-9 border-border bg-transparent px-2" aria-label={t.userMenu}>
          <Avatar user={user} className="size-6 text-[10px]" />
          <span className="hidden min-[1280px]:inline">{user.username}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 overflow-hidden p-0">
        {/* Carte de profil façon Discord : bannière en fond, avatar en débord. */}
        <div className="relative">
          <div
            className={cn(
              "h-16 w-full bg-cover bg-center",
              !user.bannerUrl && "bg-gradient-to-br from-secondary to-background",
            )}
            style={user.bannerUrl ? { backgroundImage: `url(${JSON.stringify(user.bannerUrl)})` } : undefined}
          />
          <Avatar user={user} className="absolute left-3 -bottom-4 size-10 border-2 border-popover text-sm" />
        </div>
        <p className="px-3 pb-2 pt-6 text-sm font-medium">{user.username}</p>
        <div className="p-1">
          {user.hasAdminAccess && (
            <DropdownMenuItem asChild>
              <Link to="/admin/actualites">{t.adminLink}</Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <Link to="/compte">{t.account}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="https://discord.gg/u45cfYAa4v" target="_blank" rel="noreferrer">
              <FaDiscord />
              {t.circleDiscord}
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void logout()}>{t.logout}</DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
