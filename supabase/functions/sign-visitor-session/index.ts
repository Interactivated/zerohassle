import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import {
  isLegacyClientSessionId,
  legacyWidgetCompatEnabled,
  mintVisitorSessionId,
  signVisitorSession,
  verifySignedToken,
} from "../_shared/visitor-session.ts";
import {
  widgetCorsHeaders,
  handleCorsPreflightRequest,
  enforceRateLimits,
  scaleRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
  getClaimedClientIP,
  corsResponse,
  corsErrorResponse,
} from "../_shared/cors.ts";

/**
 * Issues the signed visitor session token used by the chat widget.
 *
 * The session ID is created here, on the server. A caller can never choose
 * which session it gets a signature for:
 *  - `existingToken` with a valid signature is returned unchanged (renewal),
 *  - otherwise a brand-new session ID is minted and signed.
 *
 * Compatibility: widget bundles released before server-side minting send
 * their own `sessionId`. While LEGACY_WIDGET_COMPAT is not set to
 * "false", such an ID is still signed, but only when it has the legacy
 * format and has never been used by any conversation or ticket, so it cannot
 * be used to take over somebody else's session.
 */
async function isUnusedSessionId(sessionId: string): Promise<boolean> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return false;
  const supabase = createClient(supabaseUrl, serviceKey);
  const [conversations, tickets] = await Promise.all([
    supabase.from("chat_conversations").select("id").eq("visitor_session_id", sessionId).limit(1),
    supabase.from("support_tickets").select("id").eq("visitor_session_id", sessionId).limit(1),
  ]);
  if (conversations.error || tickets.error) return false; // fail closed
  return (conversations.data?.length ?? 0) === 0 && (tickets.data?.length ?? 0) === 0;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Session signing is sensitive: one bucket on the address reported by trusted
  // infrastructure, one on the address the caller claims.
  const trustedIP = getClientIP(req);
  const rateLimited = enforceRateLimits([
    { key: `sign-visitor-session:${getClaimedClientIP(req)}`, config: RATE_LIMIT_PRESETS.WIDGET },
    { key: `sign-visitor-session:net:${trustedIP}`, config: scaleRateLimit(RATE_LIMIT_PRESETS.WIDGET, 10) },
  ], widgetCorsHeaders);
  if (rateLimited) return rateLimited;

  try {
    const secret = Deno.env.get("VISITOR_SESSION_SECRET");
    if (!secret) {
      console.error("[sign-visitor-session] VISITOR_SESSION_SECRET not configured");
      return corsErrorResponse("Server configuration error", 500, widgetCorsHeaders);
    }

    const body: { existingToken?: unknown; sessionId?: unknown } =
      await req.json().catch(() => ({}));

    // 1) Renewal: a token we signed earlier stays valid and is returned as is.
    const renewedSessionId = await verifySignedToken(body?.existingToken, secret);
    if (renewedSessionId && typeof body.existingToken === "string") {
      return corsResponse(
        { signedToken: body.existingToken, sessionId: renewedSessionId, minted: false },
        { status: 200 },
        widgetCorsHeaders,
      );
    }

    // 2) Compatibility path for older widget bundles (see header comment).
    const legacyAllowed = legacyWidgetCompatEnabled();
    if (legacyAllowed && body?.existingToken === undefined && isLegacyClientSessionId(body?.sessionId)) {
      if (await isUnusedSessionId(body.sessionId)) {
        const signature = await signVisitorSession(body.sessionId, secret);
        console.log("[sign-visitor-session] Signed legacy client session (redacted)");
        return corsResponse(
          { signedToken: `${body.sessionId}.${signature}`, sessionId: body.sessionId, minted: false, legacy: true },
          { status: 200 },
          widgetCorsHeaders,
        );
      }
      console.warn("[sign-visitor-session] Refused to sign a session ID that is already in use");
      return corsErrorResponse("Session already in use", 409, widgetCorsHeaders);
    }

    // 3) Default: mint a new session on the server.
    const sessionId = mintVisitorSessionId();
    const signature = await signVisitorSession(sessionId, secret);
    console.log("[sign-visitor-session] Minted session (redacted)");
    return corsResponse(
      { signedToken: `${sessionId}.${signature}`, sessionId, minted: true },
      { status: 200 },
      widgetCorsHeaders,
    );
  } catch (error) {
    console.error("[sign-visitor-session] Error:", error instanceof Error ? error.message : "Unknown error");
    return corsErrorResponse("Internal server error", 500, widgetCorsHeaders);
  }
});
