import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface NotificationRequest {
  visitorEmail: string;
  ticketNumber: string;
  subject: string;
  status: string;
  priority: string;
  assignedTo?: string;
  isNewTicket?: boolean;
  widgetId?: string;
}

async function logNotification(supabase: any, type: string, provider: string, success: boolean, data: any) {
  try {
    await supabase.from("notification_logs").insert({
      notification_type: type, provider, success,
      recipient_email: data.recipientEmail, widget_id: data.widgetId,
      subject: data.subject, body: data.body?.substring(0, 500),
      provider_response: data.providerResponse, error_message: data.errorMessage,
      metadata: data.metadata,
    });
  } catch (logError) {
    console.error("[notification-log] Failed:", logError);
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  try {
    const { visitorEmail, ticketNumber, subject, status, priority, assignedTo, isNewTicket, widgetId }: NotificationRequest = await req.json();

    if (!visitorEmail || !ticketNumber) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } });
    }

    const statusLabels: Record<string, string> = { open: 'Open', in_progress: 'In Progress', resolved: 'Resolved', closed: 'Closed' };
    const priorityColors: Record<string, string> = { low: '#6B7280', medium: '#3B82F6', high: '#F59E0B', urgent: '#EF4444' };
    const isCreation = status === 'open' || isNewTicket;
    const emailSubject = isCreation ? `Ticket Created: ${ticketNumber} - ${subject}` : `Ticket Update: ${ticketNumber} - ${subject}`;

    const __brand = await loadEmailBrand(supabase, widgetId);
    const { data, error } = await resend.emails.send({
      from: __brand.from('Support <noreply@example.com>'),
      ...(__brand.replyTo ? { replyTo: __brand.replyTo } : {}),
      to: [visitorEmail],
      subject: emailSubject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            ${__brand.logoHtml('<img src="https://your-domain.example/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />')}
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">${isCreation ? 'Support Ticket Created' : 'Support Ticket Update'}</h1>
          </div>
          <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <p style="color: #374151; font-size: 16px; margin: 0 0 15px;"><strong>Ticket #${ticketNumber}:</strong> ${subject}</p>
            <p style="color: #374151; font-size: 14px; margin: 0;"><strong>Status:</strong> ${statusLabels[status] || status} | <strong>Priority:</strong> <span style="color: ${priorityColors[priority] || '#6B7280'}">${priority.toUpperCase()}</span></p>
          </div>
          <div style="padding: 20px; text-align: center;">
            <p style="color: #9ca3af; font-size: 12px; margin: 0;">${__brand.footerText}</p>
          </div>
        </div>
      `,
    });

    await logNotification(supabase, "email", "resend", !error, { recipientEmail: visitorEmail, widgetId, subject: emailSubject, providerResponse: error ? { error: error.message } : { id: data?.id }, errorMessage: error?.message, metadata: { ticketNumber, status, priority, isNewTicket } });

    if (error) return new Response(JSON.stringify({ error: 'Failed to send email' }), { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } });

    return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } });
  }
});
