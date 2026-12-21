/**
 * Rate limits for creating a support ticket. Every ticket can send an email
 * to the address the caller supplies, so the buckets are keyed on things the
 * caller cannot rotate freely: the signed visitor session, the signed-in
 * user, the recipient mailbox and the widget, plus the network address.
 */
import type { RateLimitConfig, RateLimitRule } from "../_shared/rate-limit.ts";

export const TICKET_LIMITS = {
  /** One network address (not applied to calls from another function, which share one address). */
  ip: { maxRequests: 5, windowSeconds: 60 },
  /** One visitor session. */
  session: { maxRequests: 5, windowSeconds: 600 },
  /** One signed-in team member creating tickets from the dashboard. */
  user: { maxRequests: 30, windowSeconds: 60 },
  /** Ticket-created emails to one mailbox. */
  email: { maxRequests: 5, windowSeconds: 3600 },
  /** Visitor-created tickets on one widget. */
  widget: { maxRequests: 60, windowSeconds: 600 },
} as const satisfies Record<string, RateLimitConfig>;

export interface TicketLimitInput {
  ip: string | null;
  /** True when another edge function (for example the chat assistant) makes the call. */
  internal: boolean;
  sessionId: string | null;
  userId: string | null;
  email: string | null;
  widgetId: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed, lower-cased address, or null when it is not a plausible email. */
export function normalizeTicketEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

export function ticketRateLimitRules(input: TicketLimitInput): RateLimitRule[] {
  const p = "create-support-ticket";
  return [
    { key: !input.internal && input.ip ? `${p}:ip:${input.ip}` : null, config: TICKET_LIMITS.ip },
    { key: input.sessionId ? `${p}:session:${input.sessionId}` : null, config: TICKET_LIMITS.session },
    { key: input.userId ? `${p}:user:${input.userId}` : null, config: TICKET_LIMITS.user },
    { key: input.email ? `${p}:email:${input.email}` : null, config: TICKET_LIMITS.email },
    // Team members are limited per user; the per-widget ceiling is for visitor traffic.
    { key: !input.userId && input.widgetId ? `${p}:widget:${input.widgetId}` : null, config: TICKET_LIMITS.widget },
  ];
}

/**
 * Stored limits. The in-memory buckets above live in one function instance
 * and are lost when it restarts, so the same ceilings are also checked
 * against the tickets already saved: these hold across instances.
 */
export interface TicketCountQuery {
  column: "visitor_session_id" | "visitor_email" | "widget_id";
  value: string;
  /** Only tickets created at or after this moment are counted. */
  sinceIso: string;
  /** Match the value regardless of letter case (email addresses). */
  caseInsensitive?: boolean;
}

export type TicketCounter = (query: TicketCountQuery) => Promise<number>;

/** Returns the name of the first ceiling already reached, or null when the ticket may be created. */
export async function reachedStoredTicketLimit(
  input: Pick<TicketLimitInput, "sessionId" | "userId" | "email" | "widgetId">,
  count: TicketCounter,
  now: number = Date.now(),
): Promise<"session" | "email" | "widget" | null> {
  const since = (config: RateLimitConfig) => new Date(now - config.windowSeconds * 1000).toISOString();
  const checks: Array<{ name: "session" | "email" | "widget"; query: TicketCountQuery | null; max: number }> = [
    {
      name: "session",
      query: input.sessionId ? { column: "visitor_session_id", value: input.sessionId, sinceIso: since(TICKET_LIMITS.session) } : null,
      max: TICKET_LIMITS.session.maxRequests,
    },
    {
      name: "email",
      query: input.email ? { column: "visitor_email", value: input.email, sinceIso: since(TICKET_LIMITS.email), caseInsensitive: true } : null,
      max: TICKET_LIMITS.email.maxRequests,
    },
    {
      name: "widget",
      query: !input.userId && input.widgetId ? { column: "widget_id", value: input.widgetId, sinceIso: since(TICKET_LIMITS.widget) } : null,
      max: TICKET_LIMITS.widget.maxRequests,
    },
  ];
  for (const check of checks) {
    if (check.query && (await count(check.query)) >= check.max) return check.name;
  }
  return null;
}

/** Escapes the wildcard characters of a case-insensitive database match. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
