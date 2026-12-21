/**
 * Decides whether the caller of a service-role endpoint may act on a support
 * ticket. Same rules as reading a ticket (get-ticket-detail):
 *
 *  1. another edge function (service role key / internal secret),
 *  2. a signed-in user who works on the ticket's widget,
 *  3. the visitor whose signed session created the ticket,
 *  4. a visitor who proved ownership of the ticket's email address with a
 *     one-time code in the last 30 minutes.
 *
 * The gateway's JWT check is not a caller check: it accepts the public anon key.
 */
import { extractBearerToken, type SupabaseDatabaseClient } from "./auth.ts";
import { isInternalServiceRequest } from "./internal-auth.ts";
import { verifyUserWidgetAccess } from "./security.ts";
import { table } from "./types.ts";
import { validateVisitorSession } from "./visitor-session.ts";

export const TICKET_OTP_WINDOW_MS = 30 * 60 * 1000;

export interface TicketAccessRow {
  widget_id: string | null;
  visitor_session_id?: string | null;
  visitor_email?: string | null;
}

export type TicketCaller =
  | { allowed: true; via: "internal" }
  | { allowed: true; via: "user"; userId: string }
  | { allowed: true; via: "visitor"; sessionId: string }
  | { allowed: true; via: "otp" }
  | { allowed: false; reason: string };

/** The signed-in user behind the request, when the bearer token is a real user session. */
export async function userIdFromRequest(
  req: Request,
  supabase: SupabaseDatabaseClient,
): Promise<string | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  return !error && data?.user?.id ? data.user.id : null;
}

export async function authorizeTicketCaller(
  req: Request,
  supabase: SupabaseDatabaseClient,
  ticket: TicketAccessRow,
  now: number = Date.now(),
): Promise<TicketCaller> {
  if (await isInternalServiceRequest(req)) return { allowed: true, via: "internal" };

  const userId = await userIdFromRequest(req, supabase);
  if (userId && ticket.widget_id && await verifyUserWidgetAccess(supabase, userId, ticket.widget_id)) {
    return { allowed: true, via: "user", userId };
  }

  const sessionId = await validateVisitorSession(req);
  if (sessionId && ticket.visitor_session_id && ticket.visitor_session_id === sessionId) {
    return { allowed: true, via: "visitor", sessionId };
  }

  if (ticket.visitor_email && ticket.widget_id) {
    const { data } = await table(supabase, "ticket_access_otps")
      .select("id")
      .eq("email", ticket.visitor_email.toLowerCase())
      .eq("widget_id", ticket.widget_id)
      .eq("verified", true)
      .gt("used_at", new Date(now - TICKET_OTP_WINDOW_MS).toISOString())
      .limit(1)
      .maybeSingle();
    if (data) return { allowed: true, via: "otp" };
  }

  return { allowed: false, reason: "No account access, visitor session or verified email for this ticket" };
}

/** Only the widget's team (or another function) may write as an agent. */
export function mayActAsAgent(caller: TicketCaller): boolean {
  return caller.allowed && (caller.via === "user" || caller.via === "internal");
}
