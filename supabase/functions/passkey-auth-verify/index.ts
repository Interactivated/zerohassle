import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

interface AssertionCredential {
  id?: unknown;
  response?: { clientDataJSON?: unknown; authenticatorData?: unknown };
}

function validateCredential(credential: AssertionCredential | null | undefined): boolean {
  return !!credential && 
         typeof credential.id === 'string' && 
         credential.id.length > 0 &&
         !!credential.response &&
         typeof credential.response.clientDataJSON === 'string' &&
         typeof credential.response.authenticatorData === 'string';
}

// WebAuthn authentication verification
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `passkey-auth-verify:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { credential } = await req.json();
    
    if (!validateCredential(credential)) {
      return corsErrorResponse("Invalid credential data", 400, adminCorsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Decode clientDataJSON
    const clientDataJSON = JSON.parse(atob(credential.response.clientDataJSON));
    
    // The challenge from clientDataJSON is in base64url format
    const receivedChallenge = sanitizePlainText(clientDataJSON.challenge, 500);
    
    console.log("[passkey-auth-verify] Processing authentication request");

    // Verify challenge exists (challenge is stored as base64url)
    const { data: challengeData, error: challengeError } = await adminClient
      .from("passkey_challenges")
      .select("*")
      .eq("challenge", receivedChallenge)
      .eq("type", "authentication")
      .gt("expires_at", new Date().toISOString())
      .single();

    if (challengeError || !challengeData) {
      console.error("[passkey-auth-verify] Challenge lookup failed:", { error: challengeError?.message });
      return corsErrorResponse("Invalid or expired challenge", 400, adminCorsHeaders);
    }

    // Delete used challenge
    await adminClient
      .from("passkey_challenges")
      .delete()
      .eq("id", challengeData.id);

    // Verify type
    if (clientDataJSON.type !== "webauthn.get") {
      return corsErrorResponse("Invalid credential type", 400, adminCorsHeaders);
    }

    // Find passkey by credential ID
    const { data: passkey, error: passkeyError } = await adminClient
      .from("user_passkeys")
      .select("*")
      .eq("credential_id", credential.id)
      .single();

    if (passkeyError || !passkey) {
      return corsErrorResponse("Passkey not found", 401, adminCorsHeaders);
    }

    // Get user email for signing in
    const { data: userData, error: userError } = await adminClient.auth.admin.getUserById(
      passkey.user_id
    );

    if (userError || !userData?.user) {
      return corsErrorResponse("User not found", 401, adminCorsHeaders);
    }

    // Update last used timestamp and counter
    await adminClient
      .from("user_passkeys")
      .update({ 
        last_used_at: new Date().toISOString(),
        counter: passkey.counter + 1,
      })
      .eq("id", passkey.id);

    // Generate a magic link token for the user
    // This creates a one-time login link that can be used to sign in
    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: userData.user.email!,
      options: {
        redirectTo: `${req.headers.get("origin") || "https://zerohassle.ai"}/auth`,
      },
    });

    if (linkError || !linkData) {
      console.error("[passkey-auth-verify] Failed to generate magic link:", { error: linkError?.message });
      return corsErrorResponse("Failed to authenticate", 500, adminCorsHeaders);
    }

    // Extract the token from the link
    // The link format is: {redirectTo}#access_token=...&refresh_token=...
    const tokenHash = linkData.properties?.hashed_token;
    
    // Return the verification token for client-side authentication
    return corsResponse({ 
      success: true,
      email: userData.user.email,
      verificationToken: tokenHash,
      // Return the full properties for OTP verification
      emailOtp: linkData.properties?.email_otp,
    }, {}, adminCorsHeaders);
  } catch (error) {
    console.error("[passkey-auth-verify] Error verifying authentication:", { error: error instanceof Error ? error.message : 'Unknown error' });
    return corsErrorResponse("Failed to verify authentication", 500, adminCorsHeaders);
  }
});
