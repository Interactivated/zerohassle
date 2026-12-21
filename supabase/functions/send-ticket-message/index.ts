import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimits, getClientIP, RATE_LIMIT_PRESETS } from "../_shared/cors.ts";
import { escapeHtml } from "../_shared/html.ts";
import { authorizeTicketCaller, mayActAsAgent } from "../_shared/ticket-access.ts";
import { isTicketAttachmentUrl } from "./attachment.ts";
import { internalAuthHeaders } from "../_shared/internal-auth.ts";
import {
  TicketMessageSchema,
  sanitizePlainText,
} from "../_shared/validation.ts";
import { table, type DbClient } from "../_shared/types.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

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

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const rawBody = await req.json().catch(() => ({}));
    const parsedBody = TicketMessageSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      console.warn('[send-ticket-message] Invalid payload', parsedBody.error.issues);
      return new Response(
        JSON.stringify({ error: 'Invalid payload' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const {
      ticketId,
      message,
      visitorEmail,
      senderType,
      senderName,
      senderUserId,
      attachmentUrl,
      attachmentName,
      attachmentType,
      attachmentSize,
    } = parsedBody.data;

    const sanitizedMessage = sanitizePlainText(message);
    const sanitizedSenderName = senderName ? sanitizePlainText(senderName, 150) : undefined;
    const normalizedVisitorEmail = visitorEmail?.trim().toLowerCase();

    console.log('[send-ticket-message] Processing message:', { ticketId, senderType, hasAttachment: !!attachmentUrl });

    // Get ticket details
    const { data: ticket, error: ticketError } = await supabase
      .from('support_tickets')
      .select('*, widget_configurations(id, admin_email)')
      .eq('id', ticketId)
      .single();

    const deny = (error: string, status: number) => new Response(
      JSON.stringify({ error }),
      { status, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );

    if (ticketError || !ticket) {
      console.error('[send-ticket-message] Error fetching ticket:', ticketError);
      return deny('Ticket not found', 404);
    }

    // The service role bypasses row-level security and the gateway accepts the
    // public anon key, so the caller is checked here: the widget's team for
    // agent replies; the ticket's own visitor (signed session or verified
    // email) for visitor replies.
    const caller = await authorizeTicketCaller(req, supabase, ticket);
    if (!caller.allowed) return deny('Unauthorized', 403);
    if (senderType === 'agent' && !mayActAsAgent(caller)) return deny('Forbidden', 403);

    const limited = enforceRateLimits([
      { key: caller.via === 'internal' ? null : `send-ticket-message:ip:${getClientIP(req)}`, config: RATE_LIMIT_PRESETS.STANDARD },
      { key: caller.via === 'internal' ? null : `send-ticket-message:ticket:${ticketId}`, config: RATE_LIMIT_PRESETS.AI_CHAT },
    ], widgetCorsHeaders);
    if (limited) return limited;

    if (attachmentUrl && !isTicketAttachmentUrl(attachmentUrl, ticketId)) {
      return deny('Invalid attachment', 400);
    }

    // A signed-in agent is recorded as themselves, whatever the request says.
    const agentUserId = caller.via === 'user' ? caller.userId : (senderUserId || null);

    // Insert the message into ticket_messages table
    const messageData: Record<string, unknown> = {
      ticket_id: ticketId,
      content: sanitizedMessage,
      sender_type: senderType,
      sender_email: senderType === 'visitor' ? (normalizedVisitorEmail || ticket.visitor_email) : null,
      sender_name: sanitizedSenderName || null,
      sender_user_id: senderType === 'agent' ? agentUserId : null,
    };

    // Add attachment fields if provided
    if (attachmentUrl) {
      messageData.attachment_url = attachmentUrl;
      messageData.attachment_name = attachmentName;
      messageData.attachment_type = attachmentType;
      messageData.attachment_size = attachmentSize;
    }

    const { data: insertedMessage, error: insertError } = await supabase
      .from('ticket_messages')
      .insert(messageData)
      .select()
      .single();

    if (insertError) {
      console.error('[send-ticket-message] Error inserting message:', insertError);
      throw insertError;
    }

    console.log('[send-ticket-message] Message inserted:', insertedMessage.id);

    // Build attachment HTML if present
    let attachmentHtml = '';
    if (attachmentUrl) {
      attachmentHtml = `
        <p><strong>Attachment:</strong> <a href="${escapeHtml(attachmentUrl)}">${escapeHtml(attachmentName || 'Download file')}</a></p>
      `;
    }

    const widgetId = ticket.widget_configurations?.id || ticket.widget_id;

    // Send email notifications based on who sent the message
    if (senderType === 'agent') {
      // Agent responded - notify the visitor
      const visitorEmailAddr = ticket.visitor_email;
      if (visitorEmailAddr) {
        console.log('[send-ticket-message] Sending email to visitor:', visitorEmailAddr);
        
        const emailSubject = `Update on Ticket ${ticket.ticket_number}: ${ticket.subject}`;
        const __brand = await loadEmailBrand(supabase, widgetId);
        const emailResult = await resend.emails.send({
          from: __brand.from('Support <noreply@zerohassle.ai>'),
          ...(__brand.replyTo ? { replyTo: __brand.replyTo } : {}),
          to: [visitorEmailAddr],
          subject: emailSubject,
          html: `
            <h2>Support Ticket Update</h2>
            <p><strong>Ticket:</strong> ${escapeHtml(ticket.ticket_number)}</p>
            <p><strong>Subject:</strong> ${escapeHtml(ticket.subject)}</p>
            <hr/>
            <p><strong>Message from Support${sanitizedSenderName ? ` (${escapeHtml(sanitizedSenderName)})` : ''}:</strong></p>
            <p>${escapeHtml(sanitizedMessage).replace(/\n/g, '<br>')}</p>
            ${attachmentHtml}
            <hr/>
            <p style="color: #666; font-size: 12px;">
              This is an automated message regarding your support ticket. 
              Please do not reply to this email.
            </p>
          `,
        });

        // Log the notification attempt
        await logNotification(supabase, "email", "resend", !emailResult.error, {
          recipientEmail: visitorEmailAddr,
          widgetId: widgetId,
          subject: emailSubject,
          body: sanitizedMessage,
          providerResponse: emailResult.error ? { error: emailResult.error } : { id: emailResult.data?.id },
          errorMessage: emailResult.error?.message,
          metadata: { ticketId, ticketNumber: ticket.ticket_number, senderType, senderName: sanitizedSenderName },
        });

        console.log('[send-ticket-message] Resend response for visitor:', JSON.stringify(emailResult));
      }
    } else if (senderType === 'visitor') {
      // Visitor responded - notify the support team
      const adminEmail = ticket.widget_configurations?.admin_email;
      if (adminEmail) {
        console.log('[send-ticket-message] Sending email to support:', adminEmail);
        
        const customerEmail = normalizedVisitorEmail || ticket.visitor_email || 'Unknown';
        const emailSubject = `Customer Response on Ticket ${ticket.ticket_number}: ${ticket.subject}`;
        
        const emailResult = await resend.emails.send({
          from: (await loadEmailBrand(supabase, widgetId)).from('Support Notifications <noreply@zerohassle.ai>'),
          to: [adminEmail],
          subject: emailSubject,
          html: `
            <h2>Customer Response Received</h2>
            <p><strong>Ticket:</strong> ${escapeHtml(ticket.ticket_number)}</p>
            <p><strong>Subject:</strong> ${escapeHtml(ticket.subject)}</p>
            <p><strong>Customer Email:</strong> ${escapeHtml(customerEmail)}</p>
            <hr/>
            <p><strong>Message from Customer:</strong></p>
            <p>${escapeHtml(sanitizedMessage).replace(/\n/g, '<br>')}</p>
            ${attachmentHtml}
            <hr/>
            <p style="color: #666; font-size: 12px;">
              A customer has responded to this support ticket. 
              Please review and respond as needed.
            </p>
          `,
        });

        // Log the notification attempt
        await logNotification(supabase, "email", "resend", !emailResult.error, {
          recipientEmail: adminEmail,
          widgetId: widgetId,
          subject: emailSubject,
          body: sanitizedMessage,
          providerResponse: emailResult.error ? { error: emailResult.error } : { id: emailResult.data?.id },
          errorMessage: emailResult.error?.message,
          metadata: { ticketId, ticketNumber: ticket.ticket_number, senderType, customerEmail },
        });

        console.log('[send-ticket-message] Resend response for support:', JSON.stringify(emailResult));
      } else {
        console.log('[send-ticket-message] No admin email configured for widget');
      }

      // Send SMS/WhatsApp notifications to agents for new visitor message
      if (widgetId) {
        try {
          console.log('[send-ticket-message] Sending Twilio notifications for new visitor message');
          const customerEmail = normalizedVisitorEmail || ticket.visitor_email || 'A customer';
          await supabase.functions.invoke('notify-agents-twilio', {
            headers: internalAuthHeaders(),
            body: {
              widgetId,
              notificationType: 'new_message',
              message: `💬 New message on Ticket ${ticket.ticket_number} from ${customerEmail}. "${sanitizedMessage.substring(0, 100)}${sanitizedMessage.length > 100 ? '...' : ''}"`,
              ticketId
            }
          });
          console.log('[send-ticket-message] Twilio notifications sent');
        } catch (twilioError) {
          console.error('[send-ticket-message] Error sending Twilio notifications:', twilioError);
          // Don't fail if Twilio fails
        }
      }
    }

    return new Response(
      JSON.stringify({ success: true, message: insertedMessage }),
      { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[send-ticket-message] Error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
