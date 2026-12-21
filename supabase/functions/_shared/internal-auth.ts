/**
 * Authentication for calls that do not come from a signed-in person:
 * scheduled jobs (CRON_SECRET) and function-to-function calls (service role key
 * or INTERNAL_SERVICE_SECRET).
 *
 * `verify_jwt` is not enough for these endpoints: the gateway accepts the
 * public anon key as a valid JWT, so every check here is done in code,
 * in constant time, and an empty or missing secret never matches.
 */
import { corsErrorResponse, adminCorsHeaders } from "./cors.ts";
import {
  extractBearerToken,
  requireAdminAuth,
  type AuthenticatedUser,
  type SupabaseDatabaseClient,
} from "./auth.ts";

/** Secrets shorter than this are treated as "not configured". */
export const MIN_SECRET_LENGTH = 16;

const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/**
 * Constant-time string comparison. Both inputs are hashed first so the
 * comparison never leaks the length of the expected value.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

function env(name: string): string {
  try {
    return (Deno.env.get(name) ?? "").trim();
  } catch {
    return "";
  }
}

/** A candidate token is rejected outright when it is empty or is a public key. */
function isPublicOrEmpty(candidate: string): boolean {
  if (!candidate) return true;
  const publicKeys = [env("SUPABASE_ANON_KEY"), env("SUPABASE_PUBLISHABLE_KEY")].filter(Boolean);
  return publicKeys.includes(candidate);
}

async function matchesSecret(candidate: string | null, secret: string): Promise<boolean> {
  const value = (candidate ?? "").trim();
  if (secret.length < MIN_SECRET_LENGTH) return false; // not configured → never matches
  if (isPublicOrEmpty(value)) return false;
  if (isPublicOrEmpty(secret)) return false; // a secret equal to the anon key is not a secret
  return timingSafeEqual(value, secret);
}

/**
 * True when the request carries the shared CRON_SECRET, either as
 * `x-cron-secret: <secret>` or as `Authorization: Bearer <secret>`.
 */
export async function verifyCronSecret(req: Request): Promise<boolean> {
  const secret = env("CRON_SECRET");
  if (await matchesSecret(req.headers.get("x-cron-secret"), secret)) return true;
  return matchesSecret(extractBearerToken(req), secret);
}

/**
 * True for function-to-function calls: the caller presents the service role
 * key as bearer token, or INTERNAL_SERVICE_SECRET in `x-internal-secret`.
 */
export async function isInternalServiceRequest(req: Request): Promise<boolean> {
  if (await matchesSecret(extractBearerToken(req), env("SUPABASE_SERVICE_ROLE_KEY"))) return true;
  return matchesSecret(req.headers.get("x-internal-secret"), env("INTERNAL_SERVICE_SECRET"));
}

/** Scheduled job or another edge function. */
export async function isTrustedMachineRequest(req: Request): Promise<boolean> {
  return (await verifyCronSecret(req)) || (await isInternalServiceRequest(req));
}

/** Headers an edge function adds when it calls a cron-protected function itself. */
export function cronAuthHeaders(): Record<string, string> {
  const secret = env("CRON_SECRET");
  return secret.length >= MIN_SECRET_LENGTH ? { "x-cron-secret": secret } : {};
}

/**
 * Headers an edge function adds when it calls an internal-only function
 * (for example the SMS/WhatsApp alert functions). Empty when the secret is
 * not configured; the service role bearer token then identifies the caller.
 */
export function internalAuthHeaders(): Record<string, string> {
  const secret = env("INTERNAL_SERVICE_SECRET");
  return secret.length >= MIN_SECRET_LENGTH ? { "x-internal-secret": secret } : {};
}

export type CronOrAdminResult =
  | { via: "cron" | "internal" }
  | { via: "admin"; user: AuthenticatedUser }
  | { response: Response };

/**
 * Gate for scheduled functions that an administrator may also run by hand
 * from the dashboard. Order: CRON_SECRET, internal service call, admin JWT.
 */
export async function requireCronOrAdmin(
  req: Request,
  supabaseClient: SupabaseDatabaseClient,
  corsHeaders: typeof adminCorsHeaders = adminCorsHeaders,
): Promise<CronOrAdminResult> {
  if (await verifyCronSecret(req)) return { via: "cron" };
  if (await isInternalServiceRequest(req)) return { via: "internal" };

  if (!extractBearerToken(req)) {
    return { response: corsErrorResponse("Unauthorized", 401, corsHeaders) };
  }
  const auth = await requireAdminAuth(req, { supabaseClient, corsHeaders });
  if ("response" in auth) return { response: auth.response };
  return { via: "admin", user: auth.user };
}
