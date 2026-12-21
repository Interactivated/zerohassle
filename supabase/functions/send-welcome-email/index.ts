import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { errorMessage } from "../_shared/errors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { logEmailSuccess, logEmailFailure } from "../_shared/email-logger.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireAuth } from "../_shared/auth.ts";
import { table, type DbClient } from "../_shared/types.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { isPlatformAdmin } from "../_shared/security.ts";
import { resolveWelcomeRecipient } from "./recipient.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface WelcomeEmailRequest {
  email: string;
  name?: string;
}

// Helper to log notification attempts
async function logNotification(
  supabase: DbClient,
  type: string,
  provider: string,
  success: boolean,
  data: {
    recipientEmail?: string;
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

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (email sending is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-welcome-email:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // Caller: another edge function (any recipient), or a signed-in user
  // (own address only, unless they are a platform administrator).
  let userId: string | null = null;
  let userEmail: string | null = null;
  let privileged = await isInternalServiceRequest(req);
  if (!privileged) {
    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[send-welcome-email] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }
    userId = authResult.user.id;
    userEmail = authResult.user.email ?? null;
    privileged = await isPlatformAdmin(supabase, userId);
    console.log('[send-welcome-email] Authenticated user (redacted)');
  }

  try {
    const { email: requestedEmail, name }: Partial<WelcomeEmailRequest> = await req.json();

    const recipient = resolveWelcomeRecipient({ requested: requestedEmail, userEmail, privileged });
    if (!recipient.ok) {
      console.warn("[send-welcome-email] Recipient refused:", recipient.error);
      return corsErrorResponse(recipient.error, recipient.status, adminCorsHeaders);
    }
    const email = recipient.email;

    console.log(`[send-welcome-email] Sending welcome email (redacted)`);

    const sanitizedEmail = sanitizePlainText(email, 254);
    const sanitizedName = name ? sanitizePlainText(name, 100) : null;
    const displayName = sanitizedName || sanitizedEmail.split("@")[0];
    const emailSubject = "Welcome to ZeroHassle AI! 🎉";

    const emailResponse = await resend.emails.send({
      from: "ZeroHassle AI <noreply@zerohassle.ai>",
      to: [email],
      subject: emailSubject,
      html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to ZeroHassle AI</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <!-- Header with logo and gradient -->
          <tr>
            <td style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 32px 30px; text-align: center;">
              <!-- Logo -->
              <div style="margin-bottom: 16px;">
                <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Welcome to ZeroHassle AI!</h1>
              <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">Your account has been created successfully</p>
            </td>
          </tr>
          
          <!-- Main content -->
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hi ${displayName},
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                Thank you for signing up for ZeroHassle AI! We're excited to have you on board. Your <strong>30-day free trial</strong> has started, and you have full access to all Pro features.
              </p>
              
              <!-- Quick Start Steps -->
              <div style="background-color: #f9fafb; border-radius: 8px; padding: 25px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 20px; color: #111827; font-size: 18px; font-weight: 600;">🚀 Get Started in 3 Easy Steps</h2>
                
                <div style="margin-bottom: 15px; display: flex; align-items: flex-start;">
                  <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: 600; font-size: 14px; flex-shrink: 0; margin-right: 12px;">1</div>
                  <div>
                    <strong style="color: #111827;">Create Your First Widget</strong>
                    <p style="margin: 4px 0 0; color: #6b7280; font-size: 14px;">Set up an AI chat widget for your website in minutes.</p>
                  </div>
                </div>
                
                <div style="margin-bottom: 15px; display: flex; align-items: flex-start;">
                  <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: 600; font-size: 14px; flex-shrink: 0; margin-right: 12px;">2</div>
                  <div>
                    <strong style="color: #111827;">Customize Your Assistant</strong>
                    <p style="margin: 4px 0 0; color: #6b7280; font-size: 14px;">Train your AI with your knowledge base and brand voice.</p>
                  </div>
                </div>
                
                <div style="display: flex; align-items: flex-start;">
                  <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-weight: 600; font-size: 14px; flex-shrink: 0; margin-right: 12px;">3</div>
                  <div>
                    <strong style="color: #111827;">Embed on Your Website</strong>
                    <p style="margin: 4px 0 0; color: #6b7280; font-size: 14px;">Add a simple code snippet and go live!</p>
                  </div>
                </div>
              </div>
              
              <!-- CTA Button -->
              <div style="text-align: center; margin: 30px 0;">
                <a href="https://zerohassle.ai/widget" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Go to Dashboard</a>
              </div>
              
              <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                If you have any questions, feel free to reach out to our support team. We're here to help!
              </p>
            </td>
          </tr>
          
          <!-- Footer -->
          <tr>
            <td style="background-color: #f9fafb; padding: 25px 30px; border-top: 1px solid #e5e7eb;">
              <p style="margin: 0; color: #9ca3af; font-size: 13px; text-align: center;">
                © ${new Date().getFullYear()} ZeroHassle AI. All rights reserved.
              </p>
              <p style="margin: 10px 0 0; color: #9ca3af; font-size: 12px; text-align: center;">
                You received this email because you signed up for ZeroHassle AI.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `,
    });

    // Log the notification attempt (legacy)
    await logNotification(supabase, "email", "resend", !emailResponse.error, {
      recipientEmail: email,
      subject: emailSubject,
      body: "Welcome email with trial info",
      providerResponse: emailResponse.error ? { error: emailResponse.error } : { id: emailResponse.data?.id },
      errorMessage: emailResponse.error?.message,
      metadata: { displayName },
    });

    // Log to email delivery logs (new system)
    if (emailResponse.error) {
      await logEmailFailure(
        supabase,
        'send-welcome-email',
        'welcome',
        email,
        emailSubject,
        emailResponse.error?.message || 'Unknown error'
      );
    } else {
      await logEmailSuccess(
        supabase,
        'send-welcome-email',
        'welcome',
        email,
        emailSubject,
        emailResponse.data?.id
      );
    }

    console.log("[send-welcome-email] Email sent successfully:", emailResponse);

    return new Response(JSON.stringify({ success: true, data: emailResponse }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...adminCorsHeaders },
    });
  } catch (error) {
    console.error("[send-welcome-email] Error sending welcome email:", error);
    return new Response(
      JSON.stringify({ error: errorMessage(error) }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", ...adminCorsHeaders },
      }
    );
  }
};

serve(handler);
