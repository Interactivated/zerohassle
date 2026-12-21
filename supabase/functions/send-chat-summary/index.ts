// Using Deno.serve; removed std/http import
import { Resend } from "https://esm.sh/resend@2.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { authorizeConversationCaller } from "../_shared/conversation-access.ts";
import { emailSenderFor, isWhiteLabel, brandNameOf, type BrandConfig } from "../_shared/tenantBranding.ts";
import { errorMessage } from "../_shared/errors.ts";
import { contactEmail as opsAlertEmail, defaultFrom, supportEmail } from "../_shared/email-defaults.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

// Input validation
const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 255;
};

const escapeHtml = (text: string): string => {
  const map: { [key: string]: string } = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, (m) => map[m]);
};

// Simple text to HTML converter for emails with markdown support
const textToHtml = (text: string): string => {
  let html = escapeHtml(text);
  
  // Convert markdown-style formatting
  html = html
    // Bold: **text** or __text__
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    // Italic: *text* or _text_
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/_(.+?)_/g, '<em>$1</em>')
    // Links: [text](url)
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" style="color: #2563eb; text-decoration: underline;">$1</a>')
    // Headers: ## text
    .replace(/^## (.+)$/gm, '<h2 style="font-size: 1.5em; font-weight: bold; margin: 0.5em 0;">$1</h2>')
    .replace(/^### (.+)$/gm, '<h3 style="font-size: 1.25em; font-weight: bold; margin: 0.5em 0;">$1</h3>')
    // Code blocks: `code`
    .replace(/`(.+?)`/g, '<code style="background: #f3f4f6; padding: 2px 4px; border-radius: 3px; font-family: monospace;">$1</code>')
    // Line breaks
    .replace(/\n/g, '<br>');
  
  return html;
};

interface SendChatSummaryRequest {
  conversationId: string;
  userEmail?: string; // Optional - if not provided, only send to sales team
}

/** The widget settings used to brand and address the summary email. */
interface SummaryWidgetConfig extends BrandConfig {
  admin_email?: string | null;
}

const handler = async (req: Request): Promise<Response> => {
  console.log('[send-chat-summary] Function invoked');
  
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `send-chat-summary:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, widgetCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    // Validate RESEND_API_KEY
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) {
      console.error('[send-chat-summary] RESEND_API_KEY is not set');
      return new Response(
        JSON.stringify({ error: 'Email service not configured' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { conversationId, userEmail }: SendChatSummaryRequest = await req.json();
    console.log('[send-chat-summary] Request received');

    // Validate inputs
    if (!conversationId) {
      console.error('[send-chat-summary] Missing conversation ID');
      return new Response(
        JSON.stringify({ error: 'Missing conversation ID' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (userEmail && !isValidEmail(userEmail)) {
      console.error('[send-chat-summary] Invalid email address:', userEmail);
      return new Response(
        JSON.stringify({ error: 'Invalid email address' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[send-chat-summary] Sending chat summary for conversation:', conversationId);

    // Initialize Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // The transcript is emailed out, so the caller must be the visitor who owns
    // this conversation (signed session), someone on the widget's team, or
    // another edge function.
    const caller = await authorizeConversationCaller(req, supabase, String(conversationId));
    if (!caller.allowed) {
      console.warn('[send-chat-summary] Access denied');
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 403, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch conversation to get source_domain
    console.log('[send-chat-summary] Fetching conversation...');
    const { data: conversation, error: convError } = await supabase
      .from('chat_conversations')
      .select('source_domain, widget_id')
      .eq('id', conversationId)
      .single();

    if (convError) {
      console.error('[send-chat-summary] Error fetching conversation:', convError);
      throw new Error('Failed to fetch conversation');
    }
    console.log('[send-chat-summary] Conversation found:', conversation?.source_domain);

    // Fetch widget configuration based on source_domain
    const CFG_COLS = 'ai_name, domain, admin_email, lead_recipient_email, white_label, brand_name, email_from_name, email_from_address, email_reply_to';
    let widgetConfig: SummaryWidgetConfig | null = null;
    if (conversation?.widget_id) {
      const { data } = await supabase.from('widget_configurations').select(CFG_COLS).eq('id', conversation.widget_id).maybeSingle();
      widgetConfig = data;
    }
    if (!widgetConfig) {
      const { data } = await supabase.from('widget_configurations').select(CFG_COLS).eq('domain', conversation.source_domain).maybeSingle();
      widgetConfig = data;
    }

    // Fallback to default config if domain-specific not found
    let config = widgetConfig;
    if (!config) {
      const { data: defaultConfig } = await supabase
        .from('widget_configurations')
        .select(CFG_COLS)
        .eq('domain', 'default')
        .maybeSingle();
      config = defaultConfig;
    }

    // Set defaults for missing values
    const aiName = config?.ai_name || 'ZeroHassle AI';
    const adminEmail = config?.admin_email || supportEmail();
    const websiteDomain = conversation.source_domain || 'zerohassle.dev';
    const whiteLabel = isWhiteLabel(config);
    const teamName = whiteLabel ? brandNameOf(config) : aiName.replace(' AI', '').trim();
    // Tenant notification recipient ("sales team" copy). Falls back to SUPPORT_EMAIL.
    const leadRecipient: string = config?.lead_recipient_email || supportEmail();
    const contactEmail: string = whiteLabel ? (config?.email_reply_to || config?.lead_recipient_email || adminEmail) : adminEmail;
    const visitorSender = emailSenderFor(config, defaultFrom(teamName));

    // Fetch all messages from the conversation
    console.log('[send-chat-summary] Fetching messages...');
    const { data: messages, error } = await supabase
      .from('chat_messages')
      .select('role, content, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[send-chat-summary] Error fetching messages:', error);
      throw new Error('Failed to fetch conversation messages');
    }
    console.log('[send-chat-summary] Found', messages?.length || 0, 'messages');

    // Alert admin if empty transcript is being sent
    if (!messages || messages.length === 0) {
      console.warn('[send-chat-summary] Empty transcript detected, notifying admin');
      try {
        await resend.emails.send({
          from: 'ZeroHassle System Alert <noreply@zerohassle.ai>',
          to: [opsAlertEmail()],
          subject: `⚠️ Empty Chat Transcript Alert - ${conversationId}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <h2 style="color: #EF4444;">Empty Transcript Warning</h2>
              <p>An empty chat transcript was about to be sent to a user.</p>
              <ul style="color: #374151;">
                <li><strong>Conversation ID:</strong> ${conversationId}</li>
                <li><strong>User Email:</strong> ${userEmail || 'Not provided'}</li>
                <li><strong>Source Domain:</strong> ${websiteDomain}</li>
                <li><strong>Timestamp:</strong> ${new Date().toISOString()}</li>
              </ul>
              <p style="color: #6B7280; font-size: 14px;">This may indicate a bug in the chat system or data issue.</p>
            </div>
          `,
        });
        console.log('[send-chat-summary] Admin notified about empty transcript');
      } catch (alertError) {
        console.error('[send-chat-summary] Failed to send admin alert:', alertError);
      }
    }

    // Format conversation as HTML (reverse to show latest first)
    const conversationHtml = messages
      .slice()
      .reverse()
      .map(msg => {
        const timestamp = new Date(msg.created_at).toLocaleString();
        const role = msg.role === 'user' ? 'Visitor' : aiName;
        return `
          <div style="margin-bottom: 20px; padding: 15px; background-color: ${msg.role === 'user' ? '#f3f4f6' : '#e0f2fe'}; border-radius: 8px;">
            <strong style="color: #1f2937;">${role}</strong>
            <span style="color: #6b7280; font-size: 12px; margin-left: 10px;">${timestamp}</span>
            <div style="margin-top: 8px; color: #374151;">${textToHtml(msg.content)}</div>
          </div>
        `;
      })
      .join('');

    let userEmailId = null;

    // Send email to user only if email was provided
    if (userEmail) {
      console.log('[send-chat-summary] Sending email to user:', userEmail);
      const userEmailResponse = await resend.emails.send({
        from: visitorSender.from,
        ...(visitorSender.replyTo ? { reply_to: visitorSender.replyTo } : {}),
        to: [userEmail],
        subject: `Your ${teamName} Chat Conversation`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
              ${whiteLabel ? '' : '<img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />'}
              <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">Thank you for chatting with ${whiteLabel ? teamName : 'us'}!</h1>
            </div>
            <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            <p style="color: #374151;">Here's a summary of your conversation with our AI assistant:</p>
            
            <div style="margin-top: 30px;">
              ${conversationHtml}
            </div>
            
            <div style="margin-top: 40px; padding: 20px; background-color: #fef3c7; border-radius: 8px;">
              <h3 style="color: #92400e; margin-top: 0;">Ready to get started?</h3>
              <p style="color: #78350f;">Contact our sales team for a personalized consultation:</p>
              <p style="color: #78350f; margin: 10px 0;">
                <strong>Email:</strong> <a href="mailto:${contactEmail}" style="color: #F58220;">${contactEmail}</a>
              </p>
              <p style="color: #78350f;">Or visit our website at <a href="https://${websiteDomain}" style="color: #F58220;">${websiteDomain}</a></p>
            </div>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              Best regards,<br>
              The ${teamName} Team
            </p>
            </div>
          </div>
        `,
      });

      console.log('[send-chat-summary] User email sent:', userEmailResponse);
      userEmailId = userEmailResponse.data?.id;
      
      if (userEmailResponse.error) {
        console.error('[send-chat-summary] Error sending user email:', userEmailResponse.error);
        throw new Error(`Failed to send email to user: ${userEmailResponse.error.message}`);
      }
    }

    console.log('[send-chat-summary] Sending email to sales team');
    const salesEmailResponse = await resend.emails.send({
      from: emailSenderFor(config, defaultFrom("ZeroHassle Chat Bot")).from,
      to: [leadRecipient],
      ...(userEmail ? { reply_to: userEmail } : {}),
      subject: userEmail ? `New Chat Lead: ${userEmail}` : 'New Chat Conversation (No Email Provided)',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 120px; width: auto; margin-bottom: 12px;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">New Chat Conversation</h1>
          </div>
          <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
          ${userEmail ? `<p style="color: #374151;"><strong>User Email:</strong> ${userEmail}</p>` : '<p style="color: #374151;"><strong>User Email:</strong> Not provided</p>'}
          <p style="color: #374151;"><strong>Conversation ID:</strong> ${conversationId}</p>
          
          <h2 style="color: #1f2937; margin-top: 30px;">Conversation Summary:</h2>
          <div style="margin-top: 20px;">
            ${conversationHtml}
          </div>
          
          <div style="margin-top: 40px; padding: 20px; background-color: #dbeafe; border-radius: 8px;">
            <h3 style="color: #1e40af; margin-top: 0;">Action Required</h3>
            ${userEmail 
              ? `<p style="color: #1e3a8a;">Please follow up with this lead at <a href="mailto:${userEmail}" style="color: #F58220;">${userEmail}</a></p>`
              : '<p style="color: #1e3a8a;">User did not provide email. Consider this a warm lead based on conversation content.</p>'
            }
          </div>
          </div>
        </div>
      `,
    });

    console.log('[send-chat-summary] Sales email sent:', salesEmailResponse);
    
    if (salesEmailResponse.error) {
      console.error('[send-chat-summary] Error sending sales email:', salesEmailResponse.error);
      throw new Error(`Failed to send email to sales team: ${salesEmailResponse.error.message}`);
    }

    console.log('[send-chat-summary] Successfully sent all emails');
    return new Response(JSON.stringify({ 
      success: true,
      userEmailId,
      salesEmailId: salesEmailResponse.data?.id,
      message: 'Chat summary sent successfully'
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...widgetCorsHeaders,
      },
    });
  } catch (error) {
    console.error("[send-chat-summary] Error:", error);
    return new Response(
      JSON.stringify({ 
        error: errorMessage(error) || 'Failed to send chat summary',
        details: String(error)
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", ...widgetCorsHeaders },
      }
    );
  }
};

Deno.serve(handler);
