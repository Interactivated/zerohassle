import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import {
  TicketMessageSchema,
  sanitizePlainText,
} from "../_shared/validation.ts";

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

    if (ticketError) {
      console.error('[send-ticket-message] Error fetching ticket:', ticketError);
      throw ticketError;
    }

    // Insert the message into ticket_messages table
    const messageData: any = {
      ticket_id: ticketId,
      content: sanitizedMessage,
      sender_type: senderType,
      sender_email: senderType === 'visitor' ? (normalizedVisitorEmail || ticket.visitor_email) : null,
      sender_name: sanitizedSenderName || null,
      sender_user_id: senderUserId || null,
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
        <p><strong>Attachment:</strong> <a href="${attachmentUrl}">${attachmentName || 'Download file'}</a></p>
      `;
    }

    const widgetId = ticket.widget_configurations?.id || ticket.widget_id;

    // Send email notifications based on who sent the message
    if (senderType === 'agent') {
      // Agent responded - notify the visitor
      const visitorEmailAddr = visitorEmail || ticket.visitor_email;
      if (visitorEmailAddr) {
        console.log('[send-ticket-message] Sending email to visitor:', visitorEmailAddr);
        
        const emailSubject = `Update on Ticket ${ticket.ticket_number}: ${ticket.subject}`;
        const __brand = await loadEmailBrand(supabase, widgetId);
        const emailResult = await resend.emails.send({
          from: __brand.from('Support <noreply@example.com>'),
          ...(__brand.replyTo ? { replyTo: __brand.replyTo } : {}),
          to: [visitorEmailAddr],
          subject: emailSubject,
          html: `
            <h2>Support Ticket Update</h2>
            <p><strong>Ticket:</strong> ${ticket.ticket_number}</p>
            <p><strong>Subject:</strong> ${ticket.subject}</p>
            <hr/>
            <p><strong>Message from Support${sanitizedSenderName ? ` (${sanitizedSenderName})` : ''}:</strong></p>
            <p>${sanitizedMessage.replace(/\n/g, '<br>')}</p>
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
          from: (await loadEmailBrand(supabase, widgetId)).from('Support Notifications <noreply@example.com>'),
          to: [adminEmail],
          subject: emailSubject,
          html: `
            <h2>Customer Response Received</h2>
            <p><strong>Ticket:</strong> ${ticket.ticket_number}</p>
            <p><strong>Subject:</strong> ${ticket.subject}</p>
            <p><strong>Customer Email:</strong> ${customerEmail}</p>
            <hr/>
            <p><strong>Message from Customer:</strong></p>
            <p>${sanitizedMessage.replace(/\n/g, '<br>')}</p>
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
