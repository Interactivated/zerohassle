import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { errorMessage } from "../_shared/errors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { 
  widgetCorsHeaders, 
  handleCorsPreflightRequest,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
} from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { table, type DbClient } from "../_shared/types.ts";
import { contactEmail, defaultFrom } from "../_shared/email-defaults.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface ContactEmailRequest {
  name: string;
  email: string;
  company?: string;
  message: string;
}

// Input validation
const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 255;
};

const sanitizeText = (text: string, maxLength: number): string => {
  return sanitizePlainText(text).slice(0, maxLength);
};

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
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Limit contact form submissions per IP to prevent spam (STANDARD preset)
  const clientIP = getClientIP(req);
  const rateLimitResponse = enforceRateLimit(
    req,
    RATE_LIMIT_PRESETS.STANDARD,
    widgetCorsHeaders,
    `contact:${clientIP}`
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { name, email, company, message }: ContactEmailRequest = await req.json();

    // Validate inputs
    if (!name || !email || !message) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!isValidEmail(email)) {
      return new Response(
        JSON.stringify({ error: 'Invalid email address' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Sanitize inputs
    const safeName = sanitizeText(name, 100);
    const safeEmail = email.trim().toLowerCase();
    const safeCompany = company ? sanitizeText(company, 100) : undefined;
    const safeMessage = sanitizeText(message, 2000);

    console.log("Sending contact form email");

    const emailSubject = `New Contact Form Submission from ${safeName}`;

    // Send notification to the configured contact address (CONTACT_RECIPIENT_EMAIL / CONTACT_EMAIL)
    const contactRecipient = contactEmail();
    const emailResponse = await resend.emails.send({
      from: defaultFrom("ZeroHassle Contact Form"),
      to: [contactRecipient],
      replyTo: safeEmail,
      subject: emailSubject,
      text: `
New Contact Form Submission

Name: ${safeName}
Email: ${safeEmail}
${safeCompany ? `Company: ${safeCompany}\n` : ''}
Message:
${safeMessage}
      `,
    });

    // Log the notification attempt
    await logNotification(supabase, "email", "resend", !emailResponse.error, {
      recipientEmail: contactRecipient,
      subject: emailSubject,
      body: safeMessage,
      providerResponse: emailResponse.error ? { error: emailResponse.error } : { id: emailResponse.data?.id },
      errorMessage: emailResponse.error?.message,
      metadata: { senderName: safeName, senderEmail: safeEmail, company: safeCompany },
    });

    console.log("Email sent successfully:", emailResponse);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...widgetCorsHeaders,
      },
    });
  } catch (error) {
    console.error("Error in send-contact-email function:", error);
    return new Response(
      JSON.stringify({ error: errorMessage(error) }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", ...widgetCorsHeaders },
      }
    );
  }
};

serve(handler);