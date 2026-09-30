import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import Lenis from "lenis";
import { fetchMe, logoutRequest, type SessionUser } from "@/data/auth";
import { initialsOf } from "@/lib/format";
import { dictionaries, type Dictionary, type Locale } from "@/i18n/translations";

type Theme = "light" | "dark";
/** Choix de l'utilisateur : "system" suit le thème de son appareil (défaut). */
export type ThemePreference = Theme | "system";
export const THEME_PREFERENCES: ThemePreference[] = ["system", "light", "dark"];
type User = {
  id: string;
  username: string;
  initials: string;
  isAdmin: boolean;
  /** Rubriques d'administration accessibles (toutes pour un administrateur). */
  permissions: string[];
  /** Au moins une rubrique : ouvre l'entrée « Administration ». */
  hasAdminAccess: boolean;
  avatarUrl: string | null;
  bannerUrl: string | null;
};
type AppContextValue = {
  locale: Locale;
  t: Dictionary;
  setLocale: (locale: Locale) => void;
  /** Thème réellement affiché (le choix « système » est déjà résolu). */
  theme: Theme;
  themePreference: ThemePreference;
  setThemePreference: (preference: ThemePreference) => void;
  /** Passe au choix suivant : système → clair → sombre → système. */
  cycleTheme: () => void;
  user: User | null;
  /** false tant que la session n'a pas été lue auprès du backend (évite de rediriger trop tôt). */
  authReady: boolean;
  logout: () => Promise<void>;
  setScrollLocked: (locked: boolean) => void;
};
const AppContext = createContext<AppContextValue | null>(null);

const LOCALE_KEY = "le-cercle:locale";
const THEME_KEY = "le-cercle:theme";
/** Les droits peuvent changer côté serveur (page Permissions) : on relit la session à cette cadence. */
const SESSION_REFRESH_MS = 60_000;
const DARK_QUERY = "(prefers-color-scheme: dark)";

const toUser = (session: SessionUser): User => ({
  id: session.id,
  username: session.display_name,
  initials: initialsOf(session.display_name),
  isAdmin: session.is_admin,
  permissions: session.permissions,
  hasAdminAccess: session.permissions.length > 0,
  avatarUrl: session.avatar_url,
  bannerUrl: session.banner_url,
});

export function AppProviders({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("fr");
  // Défaut : le thème du système (décision développeur du 2026-09-30) ; fond clair tant que
  // le choix mémorisé n'est pas lu (contrainte n°7 du CLAUDE.md), cf. useEffect.
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>("system");
  const [systemDark, setSystemDark] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [lenis, setLenis] = useState<Lenis | null>(null);

  useEffect(() => {
    const savedLocale = localStorage.getItem(LOCALE_KEY);
    const savedTheme = localStorage.getItem(THEME_KEY);
    setLocaleState(savedLocale === "en" ? "en" : "fr");
    if (savedTheme === "light" || savedTheme === "dark") setThemePreferenceState(savedTheme);
  }, []);
  // Le thème du système est suivi en direct : si l'appareil bascule, le site suit.
  useEffect(() => {
    const query = matchMedia(DARK_QUERY);
    setSystemDark(query.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const theme: Theme = themePreference === "system" ? (systemDark ? "dark" : "light") : themePreference;
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  // La session vit dans un cookie HttpOnly côté backend : on lui demande qui est connecté.
  // Relue au retour sur l'onglet et chaque minute : un rôle ou un statut d'administrateur
  // accordé depuis la page Permissions apparaît sans se déconnecter ni recharger.
  useEffect(() => {
    let active = true;
    const load = (initial: boolean) =>
      fetchMe()
        .then((session) => active && setUser(session ? toUser(session) : null))
        .catch(() => initial && active && setUser(null)) // API injoignable : on garde l'état connu
        .finally(() => initial && active && setAuthReady(true));
    void load(true);
    const refresh = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    const timer = setInterval(refresh, SESSION_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem(LOCALE_KEY, locale);
  }, [locale]);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const instance = new Lenis({ duration: 1.15, smoothWheel: true, syncTouch: false, easing: (x) => 1 - Math.pow(2, -10 * x) });
    let frame = 0;
    const raf = (time: number) => {
      instance.raf(time);
      frame = requestAnimationFrame(raf);
    };
    frame = requestAnimationFrame(raf);
    setLenis(instance);
    return () => {
      cancelAnimationFrame(frame);
      instance.destroy();
    };
  }, []);
  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);
  const setThemePreference = useCallback((next: ThemePreference) => {
    setThemePreferenceState(next);
    localStorage.setItem(THEME_KEY, next);
  }, []);
  const cycleTheme = useCallback(
    () =>
      setThemePreference(
        THEME_PREFERENCES[(THEME_PREFERENCES.indexOf(themePreference) + 1) % THEME_PREFERENCES.length],
      ),
    [themePreference, setThemePreference],
  );
  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      setUser(null); // même si l'appel échoue : on ne garde pas un état « connecté » affiché
    }
  }, []);
  const setScrollLocked = useCallback(
    (locked: boolean) => {
      if (locked) lenis?.stop();
      else lenis?.start();
    },
    [lenis],
  );
  const value = useMemo(
    () => ({
      locale,
      t: dictionaries[locale],
      setLocale,
      theme,
      themePreference,
      setThemePreference,
      cycleTheme,
      user,
      authReady,
      logout,
      setScrollLocked,
    }),
    [locale, setLocale, theme, themePreference, setThemePreference, cycleTheme, user, authReady, logout, setScrollLocked],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("AppProviders is required");
  return value;
}
export const useI18n = () => {
  const { locale, t, setLocale } = useApp();
  return { locale, t, setLocale };
};
export const useTheme = () => {
  const { theme, themePreference, setThemePreference, cycleTheme } = useApp();
  return { theme, themePreference, setThemePreference, cycleTheme };
};
export const useAuth = () => {
  const { user, authReady, logout } = useApp();
  return { user, authReady, logout };
};
