import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { 
  widgetCorsHeaders, 
  handleCorsPreflightRequest,
  enforceRateLimit,
  enforceRateLimits,
  RATE_LIMIT_PRESETS,
  getClientIP
} from "../_shared/cors.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { generateOTP } from "../_shared/otp.ts";
import { table, type DbClient } from "../_shared/types.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

/** At most this many codes per mailbox and widget in the window below. */
const OTP_PER_EMAIL_LIMIT = { maxRequests: 5, windowSeconds: 600 };

// Helper to log notification attempts
async function logNotification(
  supabase: DbClient,
  type: string,
  provider: string,
  success: boolean,
  data: {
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
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Rate limiting: STRICT preset (5 requests per minute) per network address.
  // The address comes from trusted proxy headers, never from a caller-supplied
  // x-forwarded-for value. Calls from the chat function share one server
  // address, so they are limited per mailbox only (below).
  const isInternalCall = await isInternalServiceRequest(req);
  if (!isInternalCall) {
    const clientIP = getClientIP(req);
    const rateLimitResponse = enforceRateLimit(
      req, 
      RATE_LIMIT_PRESETS.STRICT, 
      widgetCorsHeaders,
      `otp-send:${clientIP}`
    );
    if (rateLimitResponse) return rateLimitResponse;
  }

  try {
    const { email, widgetId } = await req.json();

    console.log('Send OTP request:', { email, widgetId });

    if (!email || !widgetId) {
      return new Response(
        JSON.stringify({ error: 'Email and widgetId are required' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return new Response(
        JSON.stringify({ error: 'Invalid email format' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Per-mailbox bucket: cannot be bypassed by changing network headers.
    const emailLimited = enforceRateLimits(
      [{ key: `otp-send:email:${String(widgetId)}:${String(email).toLowerCase()}`, config: OTP_PER_EMAIL_LIMIT }],
      widgetCorsHeaders,
    );
    if (emailLimited) return emailLimited;

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Check if there are any tickets for this email
    const { data: existingTickets, error: ticketError } = await supabase
      .from('support_tickets')
      .select('id')
      .eq('widget_id', widgetId)
      .eq('visitor_email', email.toLowerCase())
      .limit(1);

    if (ticketError) {
      console.error('Error checking tickets:', ticketError);
      return new Response(
        JSON.stringify({ error: 'Failed to verify email' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!existingTickets || existingTickets.length === 0) {
      console.log('No tickets found for email:', email);
      return new Response(
        JSON.stringify({ success: false, noHistory: true, message: 'No ticket history found for this email address' }),
        { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Generate OTP
    const otpCode = generateOTP();

    // Delete any existing OTPs for this email/widget combination
    await supabase
      .from('ticket_access_otps')
      .delete()
      .eq('email', email.toLowerCase())
      .eq('widget_id', widgetId);

    // Store OTP in database
    const { error: insertError } = await supabase
      .from('ticket_access_otps')
      .insert({
        email: email.toLowerCase(),
        otp_code: otpCode,
        widget_id: widgetId,
      });

    if (insertError) {
      console.error('Error storing OTP:', insertError);
      return new Response(
        JSON.stringify({ error: 'Failed to generate OTP' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const emailSubject = 'Your Ticket Access Code';

    // Send OTP via email
    const __brand = await loadEmailBrand(supabase, widgetId);
    const { error: emailError } = await resend.emails.send({
      from: __brand.from('Support <noreply@zerohassle.ai>'),
      ...(__brand.replyTo ? { replyTo: __brand.replyTo } : {}),
      to: [email],
      subject: emailSubject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            ${__brand.logoHtml('<img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />')}
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">Ticket Access Verification</h1>
          </div>
          <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px;">You requested access to your support tickets. Use the code below to verify your email:</p>
            <div style="background: #f5f5f5; padding: 20px; text-align: center; margin: 20px 0; border-radius: 8px;">
              <span style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #1E3A8A;">${otpCode}</span>
            </div>
            <p style="color: #6b7280; font-size: 14px; margin: 0 0 8px;">This code expires in 10 minutes.</p>
            <p style="color: #6b7280; font-size: 14px; margin: 0;">If you didn't request this, please ignore this email.</p>
          </div>
          <div style="padding: 20px; text-align: center;">
            <p style="color: #9ca3af; font-size: 12px; margin: 0;">${__brand.footerText}</p>
          </div>
        </div>
      `,
    });

    // Log the notification attempt
    await logNotification(supabase, "email", "resend", !emailError, {
      recipientEmail: email,
      widgetId: widgetId,
      subject: emailSubject,
      body: `OTP code sent for ticket access`,
      providerResponse: emailError ? { error: emailError } : { success: true },
      errorMessage: emailError?.message,
      metadata: { purpose: 'ticket_access_otp' },
    });

    if (emailError) {
      console.error('Error sending email:', emailError);
      return new Response(
        JSON.stringify({ error: 'Failed to send OTP email' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('OTP sent successfully to:', email);

    return new Response(
      JSON.stringify({ success: true, message: 'OTP sent to your email' }),
      { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in send-ticket-otp:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
