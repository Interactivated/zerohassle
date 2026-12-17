import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { signVisitorSession } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (session signing is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `sign-visitor-session:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.WIDGET, widgetCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { sessionId } = await req.json();

    if (!sessionId || typeof sessionId !== 'string') {
      return corsErrorResponse('sessionId is required', 400, widgetCorsHeaders);
    }

    // Validate and sanitize sessionId format (should be UUID-fingerprint)
    const sanitizedSessionId = sanitizePlainText(sessionId, 100);
    if (sanitizedSessionId.length < 36 || sanitizedSessionId.length > 100) {
      return corsErrorResponse('Invalid sessionId format', 400, widgetCorsHeaders);
    }

    const secret = Deno.env.get('VISITOR_SESSION_SECRET');
    if (!secret) {
      console.error('[sign-visitor-session] VISITOR_SESSION_SECRET not configured');
      return corsErrorResponse('Server configuration error', 500, widgetCorsHeaders);
    }

    const signature = await signVisitorSession(sanitizedSessionId, secret);
    const signedToken = `${sanitizedSessionId}.${signature}`;

    console.log('[sign-visitor-session] Signed session (redacted)');

    return corsResponse({ signedToken }, { status: 200 }, widgetCorsHeaders);
  } catch (error) {
    console.error('[sign-visitor-session] Error:', error instanceof Error ? error.message : 'Unknown error');
    return corsErrorResponse('Internal server error', 500, widgetCorsHeaders);
  }
});
