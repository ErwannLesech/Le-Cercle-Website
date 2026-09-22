import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Charge des données et les relit régulièrement (onglet visible seulement), pour que ce qui est
 * déduit côté serveur — badge « En direct », événement qui vient de commencer — se mette à
 * jour sans recharger la page. Ne lit que notre API. Une relecture qui échoue garde les
 * dernières données affichées : l'erreur ne remonte que tant qu'on n'a rien à montrer.
 */
export function usePolled<T>(load: () => Promise<T>, refreshMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    let active = true;
    const run = () =>
      loader.current().then(
        (result) => {
          if (!active) return;
          setData(result);
          setError(null);
        },
        (failure: unknown) => {
          if (active) setError(failure instanceof Error ? failure : new Error(String(failure)));
        },
      );
    void run();
    const timer = window.setInterval(() => {
      if (!document.hidden) void run();
    }, refreshMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [attempt, refreshMs]);

  const reload = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);
  return { data, error: data ? null : error, loading: data === null && error === null, reload };
}
