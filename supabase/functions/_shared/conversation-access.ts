/**
 * Decides whether the caller of a service-role endpoint may act on a
 * conversation. Service-role functions bypass row-level security, so every
 * endpoint that takes a `conversationId` must call this first.
 *
 * Accepted callers, in order:
 *  1. another edge function (service role key / internal secret),
 *  2. the visitor who owns the conversation (HMAC-signed session token),
 *  3. a signed-in user who owns the conversation or works on its widget.
 */
import { extractBearerToken, type SupabaseDatabaseClient } from "./auth.ts";
import { isInternalServiceRequest } from "./internal-auth.ts";
import { table } from "./types.ts";
import { verifyUserWidgetAccess } from "./security.ts";
import { validateConversationAccess, validateVisitorSession } from "./visitor-session.ts";

export type ConversationCaller =
  | { allowed: true; via: "internal" }
  | { allowed: true; via: "visitor"; sessionId: string }
  | { allowed: true; via: "user"; userId: string }
  | { allowed: false; reason: string };

export async function authorizeConversationCaller(
  req: Request,
  supabase: SupabaseDatabaseClient,
  conversationId: string,
): Promise<ConversationCaller> {
  if (await isInternalServiceRequest(req)) return { allowed: true, via: "internal" };

  if (req.headers.get("x-visitor-session-token")) {
    const visitor = await validateConversationAccess(req, conversationId, supabase);
    if (visitor.valid && visitor.sessionId) {
      return { allowed: true, via: "visitor", sessionId: visitor.sessionId };
    }
  }

  const token = extractBearerToken(req);
  if (token) {
    const { data, error } = await supabase.auth.getUser(token);
    const user = data?.user;
    if (!error && user?.id) {
      const { data: row } = await table(supabase, "chat_conversations")
        .select("user_id, widget_id")
        .eq("id", conversationId)
        .maybeSingle();
      const conversation = row as { user_id: string | null; widget_id: string | null } | null;
      if (conversation) {
        if (conversation.user_id && conversation.user_id === user.id) {
          return { allowed: true, via: "user", userId: user.id };
        }
        if (conversation.widget_id && await verifyUserWidgetAccess(supabase, user.id, conversation.widget_id)) {
          return { allowed: true, via: "user", userId: user.id };
        }
      }
    }
  }

  return { allowed: false, reason: "No valid visitor session or account access for this conversation" };
}

/**
 * For requests that are not tied to a conversation yet: the caller must still
 * be an internal function, hold a valid signed visitor session, or be signed in.
 */
export async function authorizeAnonymousCaller(
  req: Request,
  supabase: SupabaseDatabaseClient,
): Promise<boolean> {
  if (await isInternalServiceRequest(req)) return true;
  if (await validateVisitorSession(req)) return true;
  const token = extractBearerToken(req);
  if (!token) return false;
  const { data, error } = await supabase.auth.getUser(token);
  return !error && Boolean(data?.user?.id);
}
