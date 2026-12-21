import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { errorMessage } from "../_shared/errors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.2";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import {
  AgentInvitationSchema,
  sanitizePlainText,
} from "../_shared/validation.ts";
import { requireAdminAuth } from "../_shared/auth.ts";
import { table, type DbClient } from "../_shared/types.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");

const sendEmail = async (to: string, subject: string, html: string) => {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "ZeroHassle <noreply@zerohassle.ai>",
      to: [to],
      subject,
      html,
    }),
  });
  return response.json();
};

interface InvitationRequest {
  agentName: string;
  agentEmail: string;
  widgetId: string;
  widgetDomain: string;
}

const generatePassword = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  let password = '';
  for (let i = 0; i < 12; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
};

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

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (admin function)
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-agent-invitation:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    // Verify the requesting user is authenticated
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing authorization header" }),
        { status: 401, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(
      authHeader.replace("Bearer ", "")
    );

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsedBody = AgentInvitationSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      console.warn("[send-agent-invitation] Invalid payload", parsedBody.error.issues);
      return new Response(
        JSON.stringify({ error: "Invalid payload" }),
        { status: 400, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    const {
      agentName: rawAgentName,
      agentEmail: rawAgentEmail,
      widgetId,
      widgetDomain: rawWidgetDomain,
    } = parsedBody.data;

    const agentName = sanitizePlainText(rawAgentName, 150);
    const agentEmail = rawAgentEmail.trim().toLowerCase();
    const widgetDomain = sanitizePlainText(rawWidgetDomain, 255);

    // Check if user already exists with this email
    const { data: existingUsers } = await supabaseAdmin.auth.admin.listUsers();
    const existingUser = existingUsers?.users?.find(u => u.email?.toLowerCase() === agentEmail);

    let userId: string;
    let password: string | null = null;
    let isNewUser = false;

    if (existingUser) {
      // User exists, use their ID
      userId = existingUser.id;
      console.log(`User ${agentEmail} already exists, using existing account`);
    } else {
      // Create new user account
      password = generatePassword();
      isNewUser = true;

      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: agentEmail,
        password: password,
        email_confirm: true, // Auto-confirm email
      });

      if (createError) {
        console.error("Error creating user:", createError);
        return new Response(
          JSON.stringify({ error: `Failed to create user: ${createError.message}` }),
          { status: 500, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      userId = newUser.user!.id;
      console.log(`Created new user ${agentEmail} with ID ${userId}`);

      // Assign 'user' role to new support agent (not admin)
      await supabaseAdmin
        .from('user_roles')
        .insert({ user_id: userId, role: 'user' });
    }

    // Add to support_agents table with password_change_required flag for new users
    const { error: agentError } = await supabaseAdmin
      .from('support_agents')
      .insert({
        widget_id: widgetId,
        user_id: userId,
        name: agentName,
        email: agentEmail,
        password_change_required: isNewUser, // Require password change for new users
      });

    if (agentError) {
      if (agentError.code === '23505') {
        return new Response(
          JSON.stringify({ error: "This agent is already added to this widget" }),
          { status: 400, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }
      console.error("Error adding support agent:", agentError);
      return new Response(
        JSON.stringify({ error: "Failed to add support agent" }),
        { status: 500, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get the base URL for the support desk login
    const supportDeskUrl = `https://zerohassle.ai/support-dashboard`;

    const emailSubject = `You've been invited as a Support Agent for ${widgetDomain}`;

    // Send invitation email
    const emailHtml = isNewUser ? `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background-color: #f4f4f5; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; padding: 24px; text-align: center; border-radius: 12px 12px 0 0; }
          .header img { height: 240px; width: auto; margin-bottom: 12px; }
          .header h1 { margin: 0; font-size: 20px; font-weight: 700; }
          .content { background: #ffffff; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e5e7eb; border-top: none; }
          .credentials { background: #f9fafb; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px solid #e5e7eb; }
          .credentials p { margin: 10px 0; }
          .credentials strong { color: #4B5563; }
          .btn { display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; margin: 20px 0; }
          .footer { text-align: center; margin-top: 20px; padding: 20px; color: #6B7280; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" />
            <h1>Welcome to ZeroHassle Support!</h1>
          </div>
          <div class="content">
            <p>Hi ${agentName},</p>
            <p>You've been added as a support agent for <strong>${widgetDomain}</strong>.</p>
            <p>Here are your login credentials:</p>
            <div class="credentials">
              <p><strong>Email:</strong> ${agentEmail}</p>
              <p><strong>Password:</strong> ${password}</p>
            </div>
            <p>⚠️ <strong>Important:</strong> Please change your password after your first login for security purposes.</p>
            <p style="text-align: center;">
              <a href="${supportDeskUrl}" class="btn">Access Support Desk</a>
            </p>
            <p>You can now view and respond to customer support tickets and live chat requests.</p>
            <div class="footer">
              <p>This is an automated message from ZeroHassle. If you didn't expect this invitation, please contact your administrator.</p>
            </div>
          </div>
        </div>
      </body>
      </html>
    ` : `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background-color: #f4f4f5; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; padding: 24px; text-align: center; border-radius: 12px 12px 0 0; }
          .header img { height: 240px; width: auto; margin-bottom: 12px; }
          .header h1 { margin: 0; font-size: 20px; font-weight: 700; }
          .content { background: #ffffff; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e5e7eb; border-top: none; }
          .btn { display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; margin: 20px 0; }
          .footer { text-align: center; margin-top: 20px; padding: 20px; color: #6B7280; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" />
            <h1>You've Been Added as a Support Agent!</h1>
          </div>
          <div class="content">
            <p>Hi ${agentName},</p>
            <p>You've been added as a support agent for <strong>${widgetDomain}</strong>.</p>
            <p>You can use your existing account credentials to log in and start responding to customer inquiries.</p>
            <p style="text-align: center;">
              <a href="${supportDeskUrl}" class="btn">Access Support Desk</a>
            </p>
            <p>You can now view and respond to customer support tickets and live chat requests.</p>
            <div class="footer">
              <p>This is an automated message from ZeroHassle. If you didn't expect this invitation, please contact your administrator.</p>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    const emailResponse = await sendEmail(
      agentEmail,
      emailSubject,
      emailHtml
    );

    // Log the notification attempt
    const emailSuccess = !emailResponse.error;
    await logNotification(supabaseAdmin, "email", "resend", emailSuccess, {
      recipientEmail: agentEmail,
      widgetId: widgetId,
      subject: emailSubject,
      body: `Agent invitation for ${widgetDomain}`,
      providerResponse: emailResponse,
      errorMessage: emailResponse.error?.message,
      metadata: { agentName, widgetDomain, isNewUser },
    });

    console.log("Invitation email sent successfully:", emailResponse);

    return new Response(
      JSON.stringify({ 
        success: true, 
        userId,
        isNewUser,
        message: isNewUser 
          ? `Invitation sent to ${agentEmail} with login credentials` 
          : `${agentEmail} has been added as a support agent` 
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json", ...adminCorsHeaders },
      }
    );
  } catch (error) {
    console.error("Error in send-agent-invitation function:", error);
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