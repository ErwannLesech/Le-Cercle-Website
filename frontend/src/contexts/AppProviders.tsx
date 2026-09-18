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
import { dictionaries, type Dictionary, type Locale } from "@/i18n/translations";

type Theme = "light" | "dark";
type User = { username: string; initials: string };
type AppContextValue = {
  locale: Locale;
  t: Dictionary;
  setLocale: (locale: Locale) => void;
  theme: Theme;
  toggleTheme: () => void;
  user: User | null;
  loginWithDiscord: () => void;
  logout: () => void;
  setScrollLocked: (locked: boolean) => void;
};
const AppContext = createContext<AppContextValue | null>(null);

const LOCALE_KEY = "le-cercle:locale";
const THEME_KEY = "le-cercle:theme";
const USER_KEY = "le-cercle:user";

export function AppProviders({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("fr");
  // Fond clair par défaut (contrainte n°7 du CLAUDE.md) — la préférence système
  // et le choix mémorisé sont appliqués juste après le montage, cf. useEffect.
  const [theme, setTheme] = useState<Theme>("light");
  const [user, setUser] = useState<User | null>(null);
  const [lenis, setLenis] = useState<Lenis | null>(null);

  useEffect(() => {
    const savedLocale = localStorage.getItem(LOCALE_KEY);
    const savedTheme = localStorage.getItem(THEME_KEY);
    const savedUser = localStorage.getItem(USER_KEY);
    setLocaleState(savedLocale === "en" ? "en" : "fr");
    const nextTheme: Theme =
      savedTheme === "light" || savedTheme === "dark"
        ? savedTheme
        : matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setTheme(nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser) as User);
      } catch {
        localStorage.removeItem(USER_KEY);
      }
    }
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
  // TODO remplacer par une vraie connexion Discord OAuth via FastAPI (contrainte n°5 du CLAUDE.md).
  const loginWithDiscord = useCallback(() => {
    const next = { username: "CercleNova", initials: "CN" };
    setUser(next);
    localStorage.setItem(USER_KEY, JSON.stringify(next));
  }, []);
  const logout = useCallback(() => {
    setUser(null);
    localStorage.removeItem(USER_KEY);
  }, []);
  const setScrollLocked = useCallback(
    (locked: boolean) => {
      if (locked) lenis?.stop();
      else lenis?.start();
    },
    [lenis],
  );
  const value = useMemo(
    () => ({ locale, t: dictionaries[locale], setLocale, theme, toggleTheme, user, loginWithDiscord, logout, setScrollLocked }),
    [locale, setLocale, theme, toggleTheme, user, loginWithDiscord, logout, setScrollLocked],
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
export const useMockAuth = () => {
  const { user, loginWithDiscord, logout } = useApp();
  return { user, loginWithDiscord, logout };
};
