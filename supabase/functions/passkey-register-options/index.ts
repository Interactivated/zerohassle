import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

// WebAuthn registration options generator
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify user with anon client
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid token" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userId = user.id;
    const userEmail = user.email || "";

    // Use service role for database operations
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Get existing passkeys to exclude
    const { data: existingPasskeys } = await adminClient
      .from("user_passkeys")
      .select("credential_id")
      .eq("user_id", userId);

    // Generate challenge - use crypto random bytes for security
    const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
    // Convert to base64url format (what WebAuthn returns in clientDataJSON)
    const challengeBase64Url = btoa(String.fromCharCode(...challengeBytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    // Store challenge for verification (store as base64url for consistent comparison)
    await adminClient.from("passkey_challenges").insert({
      challenge: challengeBase64Url,
      user_id: userId,
      type: "registration",
    });

    // Get RP ID from request origin or use default
    const origin = req.headers.get("origin") || "https://your-domain.example";
    const rpId = new URL(origin).hostname;

    // Build registration options
    const options = {
      challenge: challengeBase64Url,
      rp: {
        name: "ZeroHassle AI",
        id: rpId,
      },
      user: {
        id: btoa(userId), // Base64 encode user ID
        name: userEmail,
        displayName: userEmail.split("@")[0],
      },
      pubKeyCredParams: [
        { alg: -7, type: "public-key" },   // ES256
        { alg: -257, type: "public-key" }, // RS256
      ],
      timeout: 120000, // Increase timeout to 2 minutes
      attestation: "none" as const,
      excludeCredentials: (existingPasskeys || []).map((p) => ({
        id: p.credential_id,
        type: "public-key" as const,
        transports: ["internal", "hybrid"],
      })),
      authenticatorSelection: {
        authenticatorAttachment: "platform" as const,
        residentKey: "preferred" as const,
        userVerification: "preferred" as const,
      },
    };

    return new Response(JSON.stringify(options), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error generating registration options:", error);
    return new Response(
      JSON.stringify({ error: "Failed to generate options" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
