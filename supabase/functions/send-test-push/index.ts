import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (test push is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-test-push:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });

    const supabaseService = createClient(supabaseUrl, serviceKey);

    // Verify user using centralized auth
    const authResult = await requireAuth(req, {
      supabaseClient: supabaseUser,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[send-test-push] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;

    const { data: subscriptions } = await supabaseService
      .from("push_subscriptions")
      .select("id, endpoint")
      .eq("user_id", user.id);

    const subscriptionCount = subscriptions?.length ?? 0;

    if (subscriptionCount === 0) {
      return new Response(JSON.stringify({ 
        sent: 0, failed: 0, reason: "no_subscriptions", userId: user.id, subscriptionCount: 0,
        hint: "No push subscription found. Toggle Push Notifications OFF then ON again.",
      }), { status: 200, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));

    const payload = {
      title: body?.title ?? "Test notification",
      body: body?.body ?? "This is a test push notification.",
      icon: "/pwa-icon-192.png",
      badge: "/favicon.png",
      data: body?.data ?? { url: "/support-dashboard", source: "test" },
      targetUserIds: [user.id],
    };

    const { data: result, error: invokeError } = await supabaseService.functions.invoke(
      "send-push-notification",
      { body: payload }
    );

    if (invokeError) {
      return new Response(JSON.stringify({ error: invokeError.message, userId: user.id, subscriptionCount }), {
        status: 500,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ...result, userId: user.id, subscriptionCount }), {
      status: 200,
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
    });
  }
});
