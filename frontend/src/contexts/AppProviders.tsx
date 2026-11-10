import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchMe, logoutRequest, type SessionUser } from "@/data/auth";
import { fetchFeatures } from "@/data/coaching";
import { initialsOf } from "@/lib/format";
import { dictionaries, type Dictionary, type Locale } from "@/i18n/translations";
import { initMotion } from "@/lib/motion";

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
  /** Fiche joueur certifiée : peut écrire des actualités (page Actualités → « Écrire »). */
  canContribute: boolean;
  avatarUrl: string | null;
  bannerUrl: string | null;
  /** Coaching visible pour ce compte (public ou bêta privée). */
  coachingAccess: boolean;
  /** Profil de coach : ouvre l'espace coach. */
  isCoach: boolean;
};
/** Fonctionnalités visibles pour le visiteur, connecté ou non (menu, pied de page). */
export type Features = { coaching: boolean };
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
  features: Features;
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
  canContribute: session.can_contribute,
  avatarUrl: session.avatar_url,
  bannerUrl: session.banner_url,
  coachingAccess: Boolean(session.coaching_access),
  isCoach: Boolean(session.is_coach),
});

export function AppProviders({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("fr");
  // Défaut : le thème du système (décision développeur du 2026-09-30) ; fond clair tant que
  // le choix mémorisé n'est pas lu (contrainte n°7 du CLAUDE.md), cf. useEffect.
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>("system");
  const [systemDark, setSystemDark] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [features, setFeatures] = useState<Features>({ coaching: false });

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
    const load = (initial: boolean) => {
      fetchFeatures()
        .then((next) => active && setFeatures((current) => (current.coaching === next.coaching ? current : next)))
        .catch(() => undefined); // API injoignable : on garde l'état connu
      return fetchMe()
        .then((session) => active && setUser(session ? toUser(session) : null))
        .catch(() => initial && active && setUser(null)) // API injoignable : on garde l'état connu
        .finally(() => initial && active && setAuthReady(true));
    };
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
  // Défilement lissé, en-tête qui se masque, animations de la DA : un seul point d'entrée (lib/motion.ts).
  useEffect(() => {
    const motion = initMotion();
    return () => motion.destroy();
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
      fetchFeatures().then(setFeatures, () => undefined);
    }
  }, []);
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
      features,
    }),
    [locale, setLocale, theme, themePreference, setThemePreference, cycleTheme, user, authReady, logout, features],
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
export const useFeatures = () => useApp().features;
export const useAuth = () => {
  const { user, authReady, logout } = useApp();
  return { user, authReady, logout };
};
