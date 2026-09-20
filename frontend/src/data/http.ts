/*
  Appels à l'API FastAPI. Les adresses sont relatives (/api/...) : en
  développement Vite les relaie vers le backend (cf. vite.config.ts), en
  production le reverse proxy fait de même. Le site et l'API partagent donc
  la même origine, et le cookie de session (HttpOnly) part tout seul.
*/

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Erreurs de validation par champ (réponse 422), ex. { title: "…" }. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type ValidationDetail = { loc: (string | number)[]; msg: string };

function describeError(status: number, body: unknown): ApiError {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (Array.isArray(detail)) {
    const fields: Record<string, string> = {};
    for (const item of detail as ValidationDetail[]) {
      const key = String(item.loc?.[1] ?? item.loc?.[0] ?? "body");
      // Pydantic préfixe les erreurs de nos validateurs par « Value error, ».
      fields[key] ??= String(item.msg).replace(/^Value error, /, "");
    }
    return new ApiError(status, Object.values(fields)[0] ?? "Requête invalide", fields);
  }
  return new ApiError(status, typeof detail === "string" ? detail : `Erreur ${status}`);
}

export async function api<T>(path: string, options: { method?: string; json?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: options.json === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.json === undefined ? undefined : JSON.stringify(options.json),
  });
  if (response.status === 204) return undefined as T;
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw describeError(response.status, body);
  return body as T;
}
