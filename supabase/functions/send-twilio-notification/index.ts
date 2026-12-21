import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { table, type DbClient } from "../_shared/types.ts";

interface TwilioNotificationRequest {
  type: 'sms' | 'whatsapp';
  to: string;
  message: string;
  notificationType: 'new_request' | 'new_message' | 'ticket_update';
  widgetId?: string;
  ticketId?: string;
  conversationId?: string;
}

// Helper to log notification attempts
async function logNotification(
  supabase: DbClient,
  type: string,
  provider: string,
  success: boolean,
  data: {
    recipientPhone?: string;
    widgetId?: string;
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
      recipient_email: data.recipientPhone, // Using email field for phone number
      widget_id: data.widgetId,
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
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (internal service protection)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-twilio-notification:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // SECURITY: Validate internal service-to-service authentication
  // (service role key as bearer token, or INTERNAL_SERVICE_SECRET; compared in constant time)
  if (!(await isInternalServiceRequest(req))) {
    console.error('[send-twilio-notification] Unauthorized: invalid or missing internal secret');
    return new Response(
      JSON.stringify({ error: 'Unauthorized' }),
      { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const twilioAccountSid = Deno.env.get('TWILIO_ACCOUNT_SID');
    const twilioAuthToken = Deno.env.get('TWILIO_AUTH_TOKEN');
    const twilioPhoneNumber = Deno.env.get('TWILIO_PHONE_NUMBER');
    const twilioWhatsAppNumber = Deno.env.get('TWILIO_WHATSAPP_NUMBER');

    if (!twilioAccountSid || !twilioAuthToken) {
      console.error('[send-twilio-notification] Twilio credentials not configured');
      return new Response(
        JSON.stringify({ error: 'Twilio not configured' }),
        { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { type, to, message, notificationType, widgetId, ticketId, conversationId }: TwilioNotificationRequest = await req.json();

    if (!type || !to || !message) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: type, to, message' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate phone number format (E.164)
    const phoneRegex = /^\+[1-9]\d{1,14}$/;
    if (!phoneRegex.test(to)) {
      return new Response(
        JSON.stringify({ error: 'Invalid phone number format. Use E.164 format (e.g., +1234567890)' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let fromNumber: string;
    let toNumber: string;

    if (type === 'whatsapp') {
      if (!twilioWhatsAppNumber) {
        return new Response(
          JSON.stringify({ error: 'WhatsApp number not configured' }),
          { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      fromNumber = `whatsapp:${twilioWhatsAppNumber}`;
      toNumber = `whatsapp:${to}`;
    } else {
      if (!twilioPhoneNumber) {
        return new Response(
          JSON.stringify({ error: 'SMS phone number not configured' }),
          { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      fromNumber = twilioPhoneNumber;
      toNumber = to;
    }

    console.log(`[send-twilio-notification] Sending ${type} to ${to}`);

    // Send via Twilio API
    const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`;
    const authString = btoa(`${twilioAccountSid}:${twilioAuthToken}`);

    const formData = new URLSearchParams();
    formData.append('To', toNumber);
    formData.append('From', fromNumber);
    formData.append('Body', message);

    const twilioResponse = await fetch(twilioUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${authString}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
    });

    const twilioResult = await twilioResponse.json();

    if (!twilioResponse.ok) {
      console.error('[send-twilio-notification] Twilio error:', twilioResult);
      
      await logNotification(supabase, notificationType, `twilio_${type}`, false, {
        recipientPhone: to,
        widgetId,
        body: message,
        providerResponse: twilioResult,
        errorMessage: twilioResult.message || 'Twilio API error',
        metadata: { ticketId, conversationId },
      });

      return new Response(
        JSON.stringify({ error: twilioResult.message || 'Failed to send message' }),
        { status: twilioResponse.status, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[send-twilio-notification] Message sent successfully:', twilioResult.sid);

    await logNotification(supabase, notificationType, `twilio_${type}`, true, {
      recipientPhone: to,
      widgetId,
      body: message,
      providerResponse: { sid: twilioResult.sid, status: twilioResult.status },
      metadata: { ticketId, conversationId },
    });

    return new Response(
      JSON.stringify({ 
        success: true, 
        sid: twilioResult.sid,
        status: twilioResult.status 
      }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[send-twilio-notification] Error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
