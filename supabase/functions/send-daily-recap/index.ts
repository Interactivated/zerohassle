import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { logEmailSuccess, logEmailFailure } from "../_shared/email-logger.ts";
import { requireCronOrAdmin } from "../_shared/internal-auth.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface ConversationSummary {
  id: string;
  title: string | null;
  source_domain: string | null;
  created_at: string;
  message_count: number;
  human_requested: boolean;
  summary: string;
  messages: Array<{ role: string; content: string; created_at: string }>;
}

interface WidgetRecap {
  widget_id: string;
  widget_name: string;
  admin_email: string;
  conversations: ConversationSummary[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + "...";
}

function formatTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  const supportDashboardUrl = "https://zerohassle.ai/support";

  // Scheduled job that emails transcripts: only the cron secret (or an administrator) may run it.
  const access = await requireCronOrAdmin(req, supabase, adminCorsHeaders);
  if ("response" in access) return access.response;

  try {
    console.log("[send-daily-recap] Starting daily recap generation...");

    // Get the current time in UTC
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(yesterdayStart.getDate() - 1);

    // Find all widgets that have email_daily_recap enabled
    const { data: widgets, error: widgetsError } = await supabase
      .from('widget_configurations')
      .select('id, widget_title, domain, admin_email, email_daily_recap, daily_recap_hour, daily_recap_timezone, timezone')
      .eq('email_notifications_enabled', true)
      .eq('email_daily_recap', true)
      .not('admin_email', 'is', null);

    if (widgetsError) {
      console.error("[send-daily-recap] Error fetching widgets:", widgetsError);
      throw widgetsError;
    }

    if (!widgets || widgets.length === 0) {
      console.log("[send-daily-recap] No widgets configured for daily recap");
      return new Response(
        JSON.stringify({ success: true, message: "No widgets configured for daily recap" }),
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[send-daily-recap] Processing ${widgets.length} widgets`);

    const recapsSent: string[] = [];

    for (const widget of widgets) {
      // Get all conversations for this widget from the date range
      const { data: conversations, error: convError } = await supabase
        .from('chat_conversations')
        .select(`
          id,
          source_domain,
          created_at,
          human_requested,
          visitor_session_id,
          title
        `)
        .eq('widget_id', widget.id)
        .gte('created_at', yesterdayStart.toISOString())
        .lt('created_at', todayStart.toISOString())
        .order('created_at', { ascending: false });

      if (convError) {
        console.error(`[send-daily-recap] Error fetching conversations for widget ${widget.id}:`, convError);
        continue;
      }

      if (!conversations || conversations.length === 0) {
        console.log(`[send-daily-recap] No conversations for widget ${widget.id}`);
        continue;
      }

      console.log(`[send-daily-recap] Found ${conversations.length} conversations for widget ${widget.id}`);

      // Get message details for each conversation
      const conversationSummaries: ConversationSummary[] = [];

      for (const conv of conversations) {
        const { data: messages, error: msgError } = await supabase
          .from('chat_messages')
          .select('role, content, created_at')
          .eq('conversation_id', conv.id)
          .order('created_at', { ascending: true });

        if (msgError) {
          console.error(`[send-daily-recap] Error fetching messages for conversation ${conv.id}:`, msgError);
          continue;
        }

        // Generate a simple summary from messages
        const userMessages = messages?.filter(m => m.role === 'user') || [];
        const firstUserMessage = userMessages[0]?.content || 'No message';
        const lastUserMessage = userMessages[userMessages.length - 1]?.content || '';
        
        const summary = userMessages.length > 1 
          ? `Started: "${truncateText(firstUserMessage, 100)}" → Latest: "${truncateText(lastUserMessage, 100)}"`
          : truncateText(firstUserMessage, 200);

        conversationSummaries.push({
          id: conv.id,
          title: conv.title,
          source_domain: conv.source_domain,
          created_at: conv.created_at,
          message_count: messages?.length || 0,
          human_requested: conv.human_requested || false,
          summary,
          messages: messages?.slice(0, 10) || [], // First 10 messages for expanded view
        });
      }

      if (conversationSummaries.length === 0) continue;

      // Generate the email HTML
      const widgetName = widget.widget_title || widget.domain || 'Unknown Widget';
      const humanRequestedCount = conversationSummaries.filter(c => c.human_requested).length;
      const totalMessages = conversationSummaries.reduce((sum, c) => sum + c.message_count, 0);

      const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; padding: 0; background: #f4f4f5; }
    .container { max-width: 700px; margin: 0 auto; padding: 20px; }
    .header { background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: white; padding: 24px; border-radius: 12px 12px 0 0; text-align: center; }
    .content { background: white; padding: 30px; border-radius: 0 0 12px 12px; }
    .stats { display: flex; gap: 20px; margin: 20px 0; flex-wrap: wrap; }
    .stat { background: #f9fafb; padding: 15px 20px; border-radius: 8px; text-align: center; flex: 1; min-width: 120px; }
    .stat-value { font-size: 28px; font-weight: bold; color: #111; }
    .stat-label { font-size: 12px; color: #6b7280; text-transform: uppercase; }
    .conversation { border: 1px solid #e5e7eb; border-radius: 8px; margin: 15px 0; overflow: hidden; }
    .conv-header { background: #f9fafb; padding: 15px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
    .conv-header:hover { background: #f3f4f6; }
    .conv-meta { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 12px; font-weight: 500; }
    .badge-human { background: #fef3c7; color: #92400e; }
    .badge-time { background: #e0f2fe; color: #0c4a6e; }
    .badge-messages { background: #f0fdf4; color: #166534; }
    .conv-summary { padding: 15px; border-top: 1px solid #e5e7eb; font-size: 14px; color: #374151; line-height: 1.5; }
    .conv-details { display: none; padding: 15px; border-top: 1px solid #e5e7eb; background: #fafafa; }
    .message { padding: 8px 12px; margin: 5px 0; border-radius: 8px; font-size: 13px; }
    .message-user { background: #dbeafe; margin-left: 20px; }
    .message-assistant { background: #f3f4f6; margin-right: 20px; }
    .message-system { background: #fef3c7; font-style: italic; text-align: center; }
    .view-link { display: inline-block; background: #F58220; color: white; padding: 8px 16px; border-radius: 6px; text-decoration: none; font-size: 13px; margin-top: 10px; }
    .cta { text-align: center; margin: 30px 0; }
    .cta a { display: inline-block; background: linear-gradient(135deg, #F58220 0%, #FF6B35 100%); color: white; padding: 16px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; }
    .footer { text-align: center; padding: 20px; color: #6b7280; font-size: 12px; }
    .toggle-details { background: none; border: none; color: #3b82f6; cursor: pointer; font-size: 12px; text-decoration: underline; }
    details summary { cursor: pointer; list-style: none; }
    details summary::-webkit-details-marker { display: none; }
    details[open] .expand-text { display: none; }
    details:not([open]) .collapse-text { display: none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />
      <h1 style="margin: 0; font-size: 20px;">📊 Daily Conversation Recap</h1>
      <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">${widgetName}</p>
      <p style="margin: 5px 0 0; opacity: 0.7; font-size: 12px;">${new Date(yesterdayStart).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
    </div>
    <div class="content">
      <div class="stats">
        <div class="stat">
          <div class="stat-value">${conversationSummaries.length}</div>
          <div class="stat-label">Conversations</div>
        </div>
        <div class="stat">
          <div class="stat-value">${totalMessages}</div>
          <div class="stat-label">Total Messages</div>
        </div>
        <div class="stat">
          <div class="stat-value">${humanRequestedCount}</div>
          <div class="stat-label">Human Requests</div>
        </div>
      </div>

      <h2 style="color: #111; font-size: 18px; margin: 30px 0 15px;">Conversations</h2>
      
      ${conversationSummaries.map((conv, index) => `
        <div class="conversation">
          <details>
            <summary class="conv-header">
              <div>
                <div style="font-weight: 500; color: #111; margin-bottom: 5px;">
                  ${conv.title ? escapeHtml(conv.title) : `Session ${conv.id.substring(0, 8)}`}
                </div>
                <div class="conv-meta">
                  <span class="badge badge-time">⏰ ${formatTime(conv.created_at)}</span>
                  <span class="badge badge-messages">💬 ${conv.message_count} messages</span>
                  ${conv.human_requested ? '<span class="badge badge-human">🙋 Human Requested</span>' : ''}
                  ${conv.source_domain ? `<span class="badge" style="background: #f3f4f6; color: #374151;">🌐 ${escapeHtml(conv.source_domain)}</span>` : ''}
                </div>
              </div>
              <div>
                <span class="expand-text" style="color: #3b82f6; font-size: 12px;">▶ Expand</span>
                <span class="collapse-text" style="color: #3b82f6; font-size: 12px;">▼ Collapse</span>
              </div>
            </summary>
            <div class="conv-summary">
              <strong>Summary:</strong> ${escapeHtml(conv.summary)}
            </div>
            <div class="conv-details" style="display: block;">
              <div style="font-size: 12px; color: #6b7280; margin-bottom: 10px;">First ${Math.min(conv.messages.length, 10)} messages:</div>
              ${conv.messages.map(msg => `
                <div class="message message-${msg.role}">
                  <strong>${msg.role === 'user' ? '👤 Visitor' : msg.role === 'assistant' ? '🤖 AI' : '⚙️ System'}:</strong>
                  ${escapeHtml(truncateText(msg.content, 300))}
                </div>
              `).join('')}
              <a href="${supportDashboardUrl}?session=${conv.id}" class="view-link">View Full Conversation →</a>
            </div>
          </details>
        </div>
      `).join('')}

      <div class="cta">
        <a href="${supportDashboardUrl}">🚀 Open Support Dashboard</a>
      </div>
    </div>
    <div class="footer">
      <p>This is your daily conversation recap from ZeroHassle AI.</p>
      <p>You can manage your email preferences in widget settings.</p>
    </div>
  </div>
</body>
</html>
      `;

      // Send the email
      const emailSubject = `📊 Daily Recap: ${conversationSummaries.length} conversation${conversationSummaries.length !== 1 ? 's' : ''} - ${widgetName}`;
      const { data: emailData, error: emailError } = await resend.emails.send({
        from: 'ZeroHassle AI <noreply@zerohassle.ai>',
        to: [widget.admin_email],
        subject: emailSubject,
        html: emailHtml,
      });

      if (emailError) {
        console.error(`[send-daily-recap] Error sending email for widget ${widget.id}:`, emailError);
        
        // Log failed email delivery
        await logEmailFailure(
          supabase,
          'send-daily-recap',
          'daily_recap',
          widget.admin_email,
          emailSubject,
          emailError.message || String(emailError),
          { widgetId: widget.id, metadata: { conversation_count: conversationSummaries.length } }
        );
        continue;
      }

      console.log(`[send-daily-recap] Email sent for widget ${widget.id}:`, emailData?.id);
      recapsSent.push(widget.id);

      // Log successful email delivery
      await logEmailSuccess(
        supabase,
        'send-daily-recap',
        'daily_recap',
        widget.admin_email,
        emailSubject,
        emailData?.id,
        { widgetId: widget.id, metadata: { conversation_count: conversationSummaries.length, human_requested_count: humanRequestedCount, total_messages: totalMessages } }
      );

      // Log the notification (legacy - keep for backward compatibility)
      await supabase.from('notification_logs').insert({
        notification_type: 'daily_recap_email',
        provider: 'resend',
        success: true,
        recipient_email: widget.admin_email,
        widget_id: widget.id,
        subject: `Daily Recap: ${conversationSummaries.length} conversations`,
        metadata: { 
          conversation_count: conversationSummaries.length,
          human_requested_count: humanRequestedCount,
          total_messages: totalMessages,
        },
      });
    }

    console.log(`[send-daily-recap] Completed. Sent ${recapsSent.length} recaps.`);

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: `Sent ${recapsSent.length} daily recap emails`,
        widgets_processed: recapsSent,
      }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error("[send-daily-recap] Error:", error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
