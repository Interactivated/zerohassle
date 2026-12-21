import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as jose from "https://deno.land/x/jose@v4.14.4/index.ts";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireAuth } from "../_shared/auth.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { verifyUserWidgetAccess } from "../_shared/security.ts";
import { table, type DbClient } from "../_shared/types.ts";

interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  data?: Record<string, unknown>;
  targetUserIds?: string[];
  excludeUserIds?: string[];
  widgetId?: string;
}

interface PushSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

// Helper: URL-safe base64 encoding
function base64UrlEncode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Helper: URL-safe base64 decoding
function base64UrlDecode(str: string): Uint8Array {
  const padded = str + '==='.slice(0, (4 - str.length % 4) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Generate ECDH key pair for payload encryption
async function generateLocalKeys(): Promise<{ publicKey: Uint8Array; privateKey: CryptoKey }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const x = base64UrlDecode(publicKeyJwk.x!);
  const y = base64UrlDecode(publicKeyJwk.y!);
  
  // Uncompressed public key format (0x04 + x + y)
  const publicKey = new Uint8Array(65);
  publicKey[0] = 0x04;
  publicKey.set(x, 1);
  publicKey.set(y, 33);
  
  return { publicKey, privateKey: keyPair.privateKey };
}

// Import subscriber's public key for ECDH
async function importSubscriberKey(p256dh: string): Promise<CryptoKey> {
  const keyData = base64UrlDecode(p256dh);
  
  // Extract x and y from uncompressed public key
  const x = base64UrlEncode(keyData.slice(1, 33).buffer);
  const y = base64UrlEncode(keyData.slice(33, 65).buffer);
  
  return crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
}

// Encrypt payload using Web Push encryption (RFC 8291 / aes128gcm)
async function encryptPayload(
  payload: string,
  p256dh: string,
  auth: string
): Promise<{ ciphertext: Uint8Array; salt: Uint8Array; localPublicKey: Uint8Array }> {
  const payloadBytes = new TextEncoder().encode(payload);
  
  // Generate salt (16 random bytes)
  const salt = crypto.getRandomValues(new Uint8Array(16));
  
  // Generate local ECDH keys
  const { publicKey: localPublicKey, privateKey: localPrivateKey } = await generateLocalKeys();
  
  // Import subscriber's public key
  const subscriberKey = await importSubscriberKey(p256dh);
  
  // Derive shared secret via ECDH
  const sharedSecretBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: subscriberKey },
    localPrivateKey,
    256
  );
  const sharedSecret = new Uint8Array(sharedSecretBits);
  
  // Derive keys using HKDF
  const authSecret = base64UrlDecode(auth);
  const subscriberKeyBytes = base64UrlDecode(p256dh);
  
  // Create info for auth secret
  const authInfoPrefix = new TextEncoder().encode('WebPush: info\x00');
  const authInfo = new Uint8Array(authInfoPrefix.length + subscriberKeyBytes.length + localPublicKey.length);
  authInfo.set(authInfoPrefix, 0);
  authInfo.set(subscriberKeyBytes, authInfoPrefix.length);
  authInfo.set(localPublicKey, authInfoPrefix.length + subscriberKeyBytes.length);
  
  // Import shared secret for HKDF
  const sharedSecretKey = await crypto.subtle.importKey(
    'raw',
    sharedSecret.buffer as ArrayBuffer,
    { name: 'HKDF' },
    false,
    ['deriveBits']
  );
  
  // Derive IKM from shared secret using auth
  const ikmBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: authSecret.buffer as ArrayBuffer,
      info: authInfo.buffer as ArrayBuffer,
    },
    sharedSecretKey,
    256
  );
  
  // Import IKM for further derivation
  const ikmKey = await crypto.subtle.importKey(
    'raw',
    ikmBits,
    { name: 'HKDF' },
    false,
    ['deriveBits', 'deriveKey']
  );
  
  // Derive content encryption key
  const cekInfo = new TextEncoder().encode('Content-Encoding: aes128gcm\x00');
  const cek = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt.buffer as ArrayBuffer,
      info: cekInfo.buffer as ArrayBuffer,
    },
    ikmKey,
    { name: 'AES-GCM', length: 128 },
    false,
    ['encrypt']
  );
  
  // Derive nonce
  const nonceInfo = new TextEncoder().encode('Content-Encoding: nonce\x00');
  const nonceBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt.buffer as ArrayBuffer,
      info: nonceInfo.buffer as ArrayBuffer,
    },
    ikmKey,
    96
  );
  const nonce = new Uint8Array(nonceBits);
  
  // Add padding (1 byte record delimiter + padding)
  const paddedPayload = new Uint8Array(payloadBytes.length + 1);
  paddedPayload.set(payloadBytes, 0);
  paddedPayload[payloadBytes.length] = 0x02; // Record delimiter
  
  // Encrypt with AES-128-GCM
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    cek,
    paddedPayload
  );
  
  // Build aes128gcm header: salt (16) + rs (4) + idlen (1) + keyid (65)
  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  header[16] = (rs >> 24) & 0xff;
  header[17] = (rs >> 16) & 0xff;
  header[18] = (rs >> 8) & 0xff;
  header[19] = rs & 0xff;
  header[20] = 65; // Length of public key
  header.set(localPublicKey, 21);
  
  // Combine header + ciphertext
  const ciphertext = new Uint8Array(header.length + encrypted.byteLength);
  ciphertext.set(header, 0);
  ciphertext.set(new Uint8Array(encrypted), header.length);
  
  return { ciphertext, salt, localPublicKey };
}

// Convert VAPID private key from base64url to JWK for jose
function vapidKeyToJwk(privateKeyBase64: string, publicKeyBase64: string): jose.JWK {
  // The private key is just the 32-byte d value
  const d = privateKeyBase64;
  
  // The public key is 65 bytes: 0x04 + x (32 bytes) + y (32 bytes)
  const pubKeyBytes = base64UrlDecode(publicKeyBase64);
  const x = base64UrlEncode(pubKeyBytes.slice(1, 33).buffer);
  const y = base64UrlEncode(pubKeyBytes.slice(33, 65).buffer);
  
  return {
    kty: 'EC',
    crv: 'P-256',
    x,
    y,
    d
  };
}

// Send Web Push notification with proper VAPID and encryption
async function sendWebPush(
  subscription: PushSubscription,
  payload: string,
  vapidPublicKey: string,
  vapidPrivateKey: string
): Promise<{ success: boolean; statusCode?: number; error?: string }> {
  try {
    const url = new URL(subscription.endpoint);
    const audience = `${url.protocol}//${url.host}`;
    
    console.log(`[send-push] Sending to endpoint: ${subscription.endpoint.substring(0, 50)}...`);

    // Create VAPID JWT
    const vapidJwk = vapidKeyToJwk(vapidPrivateKey, vapidPublicKey);
    const privateKey = await jose.importJWK(vapidJwk, 'ES256');
    
    const jwt = await new jose.SignJWT({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
      sub: "mailto:support@zerohassle.ai",
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
      .sign(privateKey);

    // Encrypt the payload
    const { ciphertext } = await encryptPayload(
      payload,
      subscription.p256dh,
      subscription.auth
    );

    const isFcm = subscription.endpoint.includes("fcm.googleapis.com");
    const authorizationHeader = isFcm
      ? `WebPush ${jwt}`
      : `vapid t=${jwt}, k=${vapidPublicKey}`;

    // Send the push request
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        "Authorization": authorizationHeader,
        "Crypto-Key": `p256ecdsa=${vapidPublicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "Content-Length": ciphertext.length.toString(),
        "TTL": "86400",
        "Urgency": "high",
      },
      body: new Uint8Array(ciphertext) as unknown as BodyInit,
    });

    if (response.status === 201 || response.status === 200) {
      console.log(`[send-push] Success: ${response.status}`);
      return { success: true, statusCode: response.status };
    } else if (response.status === 404 || response.status === 410) {
      return { success: false, statusCode: response.status, error: "Subscription expired" };
    } else {
      const text = await response.text();
      console.log(`[send-push] Push response: ${response.status} - ${text}`);
      return { success: false, statusCode: response.status, error: text };
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error("[send-push] Error sending push:", errorMessage);
    return { success: false, error: errorMessage };
  }
}

// Helper to log notification attempts
async function logNotification(
  supabase: DbClient,
  type: string,
  provider: string,
  success: boolean,
  data: {
    recipientId?: string;
    recipientEmail?: string;
    widgetId?: string;
    subject?: string;
    body?: string;
    providerResponse?: unknown;
    errorMessage?: string;
    metadata?: unknown;
  }
) {
  try {
    await table(supabase, "notification_logs").insert({
      notification_type: type,
      provider: provider,
      success: success,
      recipient_id: data.recipientId,
      recipient_email: data.recipientEmail,
      widget_id: data.widgetId,
      subject: data.subject,
      body: data.body?.substring(0, 500),
      provider_response: data.providerResponse,
      error_message: data.errorMessage,
      metadata: data.metadata,
    });
  } catch (logError) {
    console.error("[notification-log] Failed to log notification:", logError);
  }
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (push notifications are sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-push-notification:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");

    if (!vapidPublicKey || !vapidPrivateKey) {
      console.error("[send-push] VAPID keys not configured");
      return new Response(
        JSON.stringify({ error: "VAPID keys not configured" }),
        { status: 500, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const payload: PushPayload = await req.json();

    // Who may send a push:
    //  - another edge function (service role key or internal secret), or
    //  - a signed-in user, only to themselves or to the team of a widget they belong to.
    if (!(await isInternalServiceRequest(req))) {
      const authResult = await requireAuth(req, { supabaseClient: supabase, corsHeaders: adminCorsHeaders });
      if ("response" in authResult) return authResult.response;
      const callerId = authResult.user.id;
      const targets = Array.isArray(payload.targetUserIds) ? payload.targetUserIds : [];
      const onlySelf = targets.length > 0 && targets.every((id) => id === callerId);
      let allowed = onlySelf;
      if (!allowed && typeof payload.widgetId === "string" && payload.widgetId) {
        allowed = await verifyUserWidgetAccess(supabase, callerId, payload.widgetId);
        if (allowed && targets.length > 0) {
          // Explicit targets must be part of that widget's team.
          const [{ data: agents }, { data: widgetRow }] = await Promise.all([
            supabase.from("support_agents").select("user_id").eq("widget_id", payload.widgetId),
            supabase.from("widget_configurations").select("owner_user_id").eq("id", payload.widgetId).maybeSingle(),
          ]);
          const team = new Set<string>((agents ?? []).map((a: { user_id: string }) => a.user_id));
          if (widgetRow?.owner_user_id) team.add(widgetRow.owner_user_id);
          allowed = targets.every((id) => team.has(id));
        }
      }
      if (!allowed) {
        return new Response(
          JSON.stringify({ error: "Not allowed to notify these users" }),
          { status: 403, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    console.log("[send-push] Received request:", {
      title: payload.title,
      targetUserIds: payload.targetUserIds?.length,
      excludeUserIds: payload.excludeUserIds?.length,
      widgetId: payload.widgetId,
    });

    // Build query for subscriptions
    let userIds: string[] = [];

    if (payload.targetUserIds && payload.targetUserIds.length > 0) {
      userIds = payload.targetUserIds;
    } else if (payload.widgetId) {
      // Get all agents/admins for this widget
      const { data: agents } = await supabase
        .from("support_agents")
        .select("user_id")
        .eq("widget_id", payload.widgetId);

      const { data: widgetConfig } = await supabase
        .from("widget_configurations")
        .select("owner_user_id")
        .eq("id", payload.widgetId)
        .single();

      const userIdSet = new Set<string>();
      agents?.forEach((a: { user_id: string }) => userIdSet.add(a.user_id));
      if (widgetConfig?.owner_user_id) {
        userIdSet.add(widgetConfig.owner_user_id);
      }

      userIds = Array.from(userIdSet);
    }

    // Exclude certain users if specified
    if (payload.excludeUserIds && payload.excludeUserIds.length > 0) {
      const excludeSet = new Set(payload.excludeUserIds);
      userIds = userIds.filter(id => !excludeSet.has(id));
    }

    if (userIds.length === 0) {
      console.log("[send-push] No users to notify");
      // Log this as an informational record so it appears in debug panel
      await logNotification(supabase, "push", "web-push", false, {
        widgetId: payload.widgetId,
        subject: payload.title,
        body: payload.body,
        errorMessage: "No target users specified",
        metadata: { targetUserIds: payload.targetUserIds, widgetId: payload.widgetId },
      });
      return new Response(
        JSON.stringify({ sent: 0, failed: 0, reason: "no_target_users" }),
        { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: subscriptions, error: subError } = await supabase
      .from("push_subscriptions")
      .select("*")
      .in("user_id", userIds);

    if (subError) {
      console.error("[send-push] Error fetching subscriptions:", subError);
      throw subError;
    }

    if (!subscriptions || subscriptions.length === 0) {
      console.log("[send-push] No subscriptions found for users:", userIds);
      // Log this so it appears in the debug panel - helps diagnose "0 sent" issues
      for (const userId of userIds) {
        await logNotification(supabase, "push", "web-push", false, {
          recipientId: userId,
          widgetId: payload.widgetId,
          subject: payload.title,
          body: payload.body,
          errorMessage: "No push subscription found for user",
          metadata: { targetUserIds: payload.targetUserIds, widgetId: payload.widgetId },
        });
      }
      return new Response(
        JSON.stringify({ sent: 0, failed: 0, reason: "no_subscriptions", userCount: userIds.length }),
        { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[send-push] Found ${subscriptions.length} subscriptions for ${userIds.length} users`);

    // Prepare notification payload
    const notificationPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || "/pwa-icon-192.png",
      badge: payload.badge || "/favicon.png",
      data: payload.data || {},
    });

    // Send to all subscriptions and log each attempt
    const results = await Promise.all(
      subscriptions.map(async (sub: PushSubscription) => {
        const result = await sendWebPush(sub, notificationPayload, vapidPublicKey, vapidPrivateKey);

        // Log the notification attempt
        await logNotification(supabase, "push", "web-push", result.success, {
          recipientId: sub.user_id,
          widgetId: payload.widgetId,
          subject: payload.title,
          body: payload.body,
          providerResponse: { statusCode: result.statusCode },
          errorMessage: result.error,
          metadata: { endpoint: sub.endpoint.substring(0, 100), data: payload.data },
        });

        // Clean up expired subscriptions
        if (result.statusCode === 404 || result.statusCode === 410) {
          console.log(`[send-push] Removing expired subscription: ${sub.id}`);
          await supabase.from("push_subscriptions").delete().eq("id", sub.id);
        }

        return result;
      })
    );

    const sent = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;

    console.log(`[send-push] Results: ${sent} sent, ${failed} failed`);

    return new Response(
      JSON.stringify({ sent, failed }),
      { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error("[send-push] Error:", errorMessage);
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
    );
  }
});
