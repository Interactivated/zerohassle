/**
 * Redirect targets that end up inside emails (password reset links) must stay
 * on origins we control: the link carries a one-time recovery token.
 */
export const DEFAULT_SITE_URL = "https://zerohassle.ai";
export const DEFAULT_ALLOWED_REDIRECT_ORIGINS = [
  "https://zerohassle.ai",
  "https://www.zerohassle.ai",
  "https://zerohassle-ai.lovable.app",
];

function readEnv(name: string): string {
  try { return (Deno.env.get(name) ?? "").trim(); } catch { return ""; }
}

/** Origins from ALLOWED_REDIRECT_ORIGINS (comma separated) plus SITE_URL and the defaults. */
export function getAllowedRedirectOrigins(): string[] {
  const fromEnv = readEnv("ALLOWED_REDIRECT_ORIGINS").split(",").map((v) => v.trim()).filter(Boolean);
  const siteUrl = readEnv("SITE_URL");
  return [...DEFAULT_ALLOWED_REDIRECT_ORIGINS, ...(siteUrl ? [siteUrl] : []), ...fromEnv];
}

export function getSiteUrl(): string {
  return (readEnv("SITE_URL") || DEFAULT_SITE_URL).replace(/\/+$/, "");
}

function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * True when `candidate` is an absolute http(s) URL whose origin is on the list.
 * List entries are exact origins; `https://*.example.com` matches one or more
 * sub-domain labels of example.com (never example.com itself).
 * Plain http is only accepted for localhost entries.
 */
export function isAllowedRedirect(candidate: unknown, allowedOrigins: string[]): boolean {
  if (typeof candidate !== "string" || candidate.length === 0 || candidate.length > 500) return false;
  const origin = originOf(candidate);
  if (!origin) return false;
  const { protocol, hostname } = new URL(origin);
  if (protocol === "http:" && hostname !== "localhost" && hostname !== "127.0.0.1") return false;

  return allowedOrigins.some((entry) => {
    const wildcard = entry.match(/^(https?:\/\/)\*\.(.+)$/i);
    if (wildcard) {
      const suffix = originOf(`${wildcard[1]}${wildcard[2]}`);
      if (!suffix) return false;
      const suffixUrl = new URL(suffix);
      const candidateUrl = new URL(origin);
      return candidateUrl.protocol === suffixUrl.protocol
        && candidateUrl.port === suffixUrl.port
        && candidateUrl.hostname.endsWith(`.${suffixUrl.hostname}`);
    }
    return originOf(entry) === origin;
  });
}

/** The requested redirect when it is allowed, otherwise the fallback on our own site. */
export function resolveSafeRedirect(candidate: unknown, allowedOrigins: string[], fallback: string): string {
  return isAllowedRedirect(candidate, allowedOrigins) ? (candidate as string) : fallback;
}
