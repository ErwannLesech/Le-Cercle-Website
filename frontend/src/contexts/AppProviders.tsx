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
  theme: Theme;
  toggleTheme: () => void;
  user: User | null;
  /** false tant que la session n'a pas été lue auprès du backend (évite de rediriger trop tôt). */
  authReady: boolean;
  logout: () => Promise<void>;
  setScrollLocked: (locked: boolean) => void;
};
const AppContext = createContext<AppContextValue | null>(null);

const LOCALE_KEY = "le-cercle:locale";
const THEME_KEY = "le-cercle:theme";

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
  // Fond clair par défaut (contrainte n°7 du CLAUDE.md) — la préférence système
  // et le choix mémorisé sont appliqués juste après le montage, cf. useEffect.
  const [theme, setTheme] = useState<Theme>("light");
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [lenis, setLenis] = useState<Lenis | null>(null);

  useEffect(() => {
    const savedLocale = localStorage.getItem(LOCALE_KEY);
    const savedTheme = localStorage.getItem(THEME_KEY);
    setLocaleState(savedLocale === "en" ? "en" : "fr");
    const nextTheme: Theme =
      savedTheme === "light" || savedTheme === "dark"
        ? savedTheme
        : matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
  }, []);
  // La session vit dans un cookie HttpOnly côté backend : on lui demande qui est connecté.
  useEffect(() => {
    let active = true;
    fetchMe()
      .then((session) => active && setUser(session ? toUser(session) : null))
      .catch(() => active && setUser(null)) // API injoignable : le site reste consultable
      .finally(() => active && setAuthReady(true));
    return () => {
      active = false;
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
  const toggleTheme = useCallback(
    () =>
      setTheme((current) => {
        const next = current === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem(THEME_KEY, next);
        return next;
      }),
    [],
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
    () => ({ locale, t: dictionaries[locale], setLocale, theme, toggleTheme, user, authReady, logout, setScrollLocked }),
    [locale, setLocale, theme, toggleTheme, user, authReady, logout, setScrollLocked],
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
  const { theme, toggleTheme } = useApp();
  return { theme, toggleTheme };
};
export const useAuth = () => {
  const { user, authReady, logout } = useApp();
  return { user, authReady, logout };
};
