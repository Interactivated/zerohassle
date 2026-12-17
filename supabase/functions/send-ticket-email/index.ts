import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

// Helper to log notification attempts
async function logNotification(
  supabase: any,
  type: string,
  provider: string,
  success: boolean,
  data: {
    recipientEmail?: string;
    widgetId?: string;
    subject?: string;
    body?: string;
    providerResponse?: any;
    errorMessage?: string;
    metadata?: any;
  }
) {
  try {
    await supabase.from("notification_logs").insert({
      notification_type: type,
      provider: provider,
      success: success,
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
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (email notifications are sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-ticket-email:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { ticketId, to, subject, body, widgetId } = await req.json();

    if (!to || !subject || !body) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate and sanitize inputs
    const sanitizedTo = sanitizePlainText(to.trim().toLowerCase());
    const sanitizedSubject = sanitizePlainText(subject, 200);
    const sanitizedBody = sanitizePlainText(body, 5000);

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(sanitizedTo)) {
      return new Response(
        JSON.stringify({ error: 'Invalid email address' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Send email
    const __brand = await loadEmailBrand(supabase, widgetId);
    const { data, error } = await resend.emails.send({
      from: __brand.from('Support <noreply@example.com>'),
      ...(__brand.replyTo ? { replyTo: __brand.replyTo } : {}),
      to: [sanitizedTo],
      subject: sanitizedSubject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            ${__brand.logoHtml('<img src="https://your-domain.example/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />')}
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">Support Message</h1>
          </div>
          <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            ${sanitizedBody.replace(/\n/g, '<br>')}
          </div>
          <div style="padding: 20px; text-align: center;">
            <p style="color: #9ca3af; font-size: 12px; margin: 0;">
              This is a message from your support team.
            </p>
            <p style="color: #9ca3af; font-size: 11px; margin: 8px 0 0;">
              ${__brand.footerText}
              ${__brand.footerText}
            </p>
          </div>
        </div>
      `,
    });

    // Log the notification attempt
    await logNotification(supabase, "email", "resend", !error, {
      recipientEmail: to,
      widgetId: widgetId,
      subject: subject,
      body: body,
      providerResponse: error ? { error: error.message } : { id: data?.id },
      errorMessage: error?.message,
      metadata: { ticketId },
    });

    if (error) throw error;

    return new Response(
      JSON.stringify({ success: true, data }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in send-ticket-email:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});