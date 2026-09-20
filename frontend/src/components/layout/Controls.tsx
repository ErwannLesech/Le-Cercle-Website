import { Link } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import { FaDiscord } from "react-icons/fa6";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth, useI18n, useTheme } from "@/contexts/AppProviders";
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

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? t.lightTheme : t.darkTheme}
      className="size-9"
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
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
          <span className="grid size-6 place-items-center rounded-full bg-secondary text-[10px] font-bold">
            {user.initials}
          </span>
          <span className="hidden min-[1280px]:inline">{user.username}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {user.isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/admin/actualites">{t.adminLink}</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled>{t.account}</DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href="https://discord.gg/placeholder" target="_blank" rel="noreferrer">
            <FaDiscord />
            {t.circleDiscord}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>{t.logout}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
