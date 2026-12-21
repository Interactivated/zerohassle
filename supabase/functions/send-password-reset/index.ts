import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, enforceRateLimits, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { getAllowedRedirectOrigins, getSiteUrl, resolveSafeRedirect } from "../_shared/redirects.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { errorMessage } from "../_shared/errors.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface PasswordResetRequest {
  email: string;
  redirectUrl: string;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Rate limiting per network address (taken from trusted proxy headers, not
  // from a caller-supplied x-forwarded-for value)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-password-reset:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, widgetCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { email, redirectUrl }: PasswordResetRequest = await req.json();

    if (!email) {
      return new Response(
        JSON.stringify({ error: "Email is required" }),
        { status: 400, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
      );
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return new Response(
        JSON.stringify({ error: "Invalid email format" }),
        { status: 400, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
      );
    }

    // Second bucket keyed on the target address: rotating IP headers does not
    // let anyone flood one mailbox with reset emails.
    const emailLimited = enforceRateLimits(
      [{ key: `send-password-reset:email:${String(email).trim().toLowerCase()}`, config: RATE_LIMIT_PRESETS.SECURITY }],
      widgetCorsHeaders,
    );
    if (emailLimited) return emailLimited;

    // The reset link carries a one-time token, so it may only point at our own
    // origins. Anything else falls back to the production change-password page.
    if (typeof redirectUrl === "string" && redirectUrl.length > 500) {
      return new Response(
        JSON.stringify({ error: "Redirect URL too long" }),
        { status: 400, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
      );
    }
    const sanitizedRedirectUrl = resolveSafeRedirect(
      redirectUrl,
      getAllowedRedirectOrigins(),
      `${getSiteUrl()}/change-password`,
    );
    if (sanitizedRedirectUrl !== redirectUrl) {
      console.warn("[send-password-reset] Redirect not on the allowlist, using site default");
    }

    // Create Supabase admin client to generate reset link
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Generate password reset link
    const { data, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email: sanitizePlainText(email),
      options: {
        redirectTo: sanitizedRedirectUrl,
      },
    });

    if (linkError) {
      console.error("[send-password-reset] Error generating reset link", { error: linkError.message });
      // Don't reveal if email exists or not for security
      return new Response(
        JSON.stringify({ success: true, message: "If an account exists, a reset email will be sent." }),
        { status: 200, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
      );
    }

    const resetLink = data.properties?.action_link;
    
    if (!resetLink) {
      console.error("[send-password-reset] No reset link generated");
      return new Response(
        JSON.stringify({ success: true, message: "If an account exists, a reset email will be sent." }),
        { status: 200, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
      );
    }

    // Send email via Resend
    const emailResponse = await resend.emails.send({
      from: "ZeroHassle AI <noreply@zerohassle.ai>",
      to: [sanitizePlainText(email)],
      subject: "Reset Your Password - ZeroHassle AI",
      html: `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
              <tr>
                <td style="padding: 40px 20px;">
                  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                    <tr>
                      <td style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 32px 30px; text-align: center;">
                        <div style="margin-bottom: 16px;">
                          <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
                        </div>
                        <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Reset Your Password</h1>
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 40px 30px;">
                        <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">Hello,</p>
                        <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">We received a request to reset your password for your ZeroHassle AI account. Click the button below to create a new password:</p>
                        <div style="text-align: center; margin: 30px 0;">
                          <a href="${resetLink}" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Reset Password</a>
                        </div>
                        <p style="margin: 0 0 15px; color: #6b7280; font-size: 14px; line-height: 1.6;">This link will expire in 1 hour for security reasons.</p>
                        <p style="margin: 0; color: #6b7280; font-size: 14px; line-height: 1.6;">If you didn't request this password reset, you can safely ignore this email. Your password will remain unchanged.</p>
                      </td>
                    </tr>
                    <tr>
                      <td style="background-color: #f9fafb; padding: 25px 30px; border-top: 1px solid #e5e7eb;">
                        <p style="margin: 0; color: #9ca3af; font-size: 13px; text-align: center;">© ${new Date().getFullYear()} ZeroHassle AI. All rights reserved.</p>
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

    console.log("Password reset email sent successfully:", emailResponse);

    return new Response(
      JSON.stringify({ success: true, message: "Password reset email sent successfully." }),
      { status: 200, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
    );
  } catch (error) {
    console.error("Error in send-password-reset function:", error);
    return new Response(
      JSON.stringify({ error: errorMessage(error) }),
      { status: 500, headers: { "Content-Type": "application/json", ...widgetCorsHeaders } }
    );
  }
};

serve(handler);
