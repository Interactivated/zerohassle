import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");

    if (!vapidPublicKey) {
      console.error("[get-vapid-public-key] VAPID_PUBLIC_KEY not configured");
      return new Response(
        JSON.stringify({ error: "VAPID public key not configured" }),
        { status: 500, headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ vapidPublicKey }),
      { headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[get-vapid-public-key] Error:", error);
    return new Response(
      JSON.stringify({ error: "Internal server error" }),
      { status: 500, headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } }
    );
  }
});
