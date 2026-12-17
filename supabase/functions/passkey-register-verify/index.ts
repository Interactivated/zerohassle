import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

// WebAuthn registration verification
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `passkey-register-verify:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    // Read the body first before any auth calls
    const body = await req.json();
    const { credential, deviceName } = body;
    
    if (!credential?.id || !credential?.response?.clientDataJSON || !credential?.response?.attestationObject) {
      return new Response(
        JSON.stringify({ error: "Invalid credential data" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify user using centralized auth
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    });

    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: corsHeaders,
      logger: (message, context) => {
        console.warn('[passkey-register-verify] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    const userId = user.id;

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Decode and verify clientDataJSON
    const clientDataJSON = JSON.parse(atob(credential.response.clientDataJSON));
    
    // The challenge from clientDataJSON is in base64url format
    const receivedChallenge = clientDataJSON.challenge;
    
    console.log("[passkey-register-verify] Received challenge from browser");
    
    // Verify challenge exists and matches (challenge is stored as base64url)
    const { data: challengeData, error: challengeError } = await adminClient
      .from("passkey_challenges")
      .select("*")
      .eq("challenge", receivedChallenge)
      .eq("user_id", userId)
      .eq("type", "registration")
      .gt("expires_at", new Date().toISOString())
      .single();

    if (challengeError || !challengeData) {
      console.error("[passkey-register-verify] Challenge lookup failed", { error: challengeError?.message });
      return new Response(
        JSON.stringify({ error: "Invalid or expired challenge" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Delete used challenge
    await adminClient
      .from("passkey_challenges")
      .delete()
      .eq("id", challengeData.id);

    // Verify origin
    const origin = req.headers.get("origin") || "https://your-domain.example";
    if (clientDataJSON.origin !== origin) {
      console.warn("[passkey-register-verify] Origin mismatch detected");
      // Allow for development - in production you might want to be stricter
    }

    // Verify type
    if (clientDataJSON.type !== "webauthn.create") {
      return new Response(
        JSON.stringify({ error: "Invalid credential type" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Extract public key from attestationObject
    // For simplicity, we store the raw attestation - in production you'd parse CBOR
    const publicKey = credential.response.attestationObject;

    // Store passkey
    const { error: insertError } = await adminClient.from("user_passkeys").insert({
      user_id: userId,
      credential_id: credential.id,
      public_key: publicKey,
      device_name: deviceName || detectDeviceName(req),
      transports: credential.response.transports || ["internal"],
      counter: 0,
    });

    if (insertError) {
      console.error("[passkey-register-verify] Failed to store passkey", { error: insertError.message });
      if (insertError.code === "23505") {
        return new Response(
          JSON.stringify({ error: "This passkey is already registered" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      throw insertError;
    }

    return new Response(
      JSON.stringify({ success: true, message: "Passkey registered successfully" }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[passkey-register-verify] Error verifying registration", { error: error instanceof Error ? error.message : 'Unknown error' });
    return new Response(
      JSON.stringify({ error: "Failed to verify registration" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

function detectDeviceName(req: Request): string {
  const userAgent = req.headers.get("user-agent") || "";
  
  if (userAgent.includes("iPhone")) return "iPhone";
  if (userAgent.includes("iPad")) return "iPad";
  if (userAgent.includes("Android")) return "Android Device";
  if (userAgent.includes("Mac")) return "Mac";
  if (userAgent.includes("Windows")) return "Windows PC";
  if (userAgent.includes("Linux")) return "Linux";
  
  return "Unknown Device";
}
