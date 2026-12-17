import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

// WebAuthn authentication options generator (no auth required)
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Generate challenge - use crypto random bytes for security
    const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
    // Convert to base64url format (what WebAuthn returns in clientDataJSON)
    const challengeBase64Url = btoa(String.fromCharCode(...challengeBytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    // Store challenge for verification (no user_id for authentication)
    await adminClient.from("passkey_challenges").insert({
      challenge: challengeBase64Url,
      user_id: null,
      type: "authentication",
    });

    // Get RP ID from request origin
    const origin = req.headers.get("origin") || "https://your-domain.example";
    const rpId = new URL(origin).hostname;

    // Build authentication options
    // Using empty allowCredentials = discoverable credentials (passkeys)
    const options = {
      challenge: challengeBase64Url,
      timeout: 120000, // 2 minutes to match registration
      rpId: rpId,
      allowCredentials: [], // Empty = use discoverable credentials
      userVerification: "preferred" as const,
    };

    return new Response(JSON.stringify(options), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error generating auth options:", error);
    return new Response(
      JSON.stringify({ error: "Failed to generate options" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
