import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { emailSenderFor, type BrandConfig } from "../_shared/tenantBranding.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimits, RATE_LIMIT_PRESETS } from "../_shared/cors.ts";
import { authorizeConversationCaller } from "../_shared/conversation-access.ts";
import type { SupabaseDatabaseClient } from "../_shared/auth.ts";
import { internalAuthHeaders } from "../_shared/internal-auth.ts";
import { defaultFrom, supportEmail } from "../_shared/email-defaults.ts";

/**
 * Each request can send email, push and paid SMS/WhatsApp alerts, so one
 * conversation may only raise a handful of them, whoever asks (the visitor's
 * button or the assistant's tool call).
 */
const PER_CONVERSATION_LIMIT = { maxRequests: 5, windowSeconds: 300 };
import { isSafeHostname } from "../_shared/security.ts";
import { errorField, errorMessage } from "../_shared/errors.ts";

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

interface RequestHumanSupportRequest {
  conversationId: string;
  userEmail?: string;
  clientMessages?: { role: string; content: string; created_at?: string }[];
}

/** The widget settings this function reads to decide who gets the email. */
interface WidgetNotifyConfig extends BrandConfig {
  id: string;
  owner_user_id?: string | null;
  admin_email?: string | null;
  email_notifications_enabled?: boolean | null;
  email_human_support_requests?: boolean | null;
}

interface TranscriptMessage {
  role: string;
  content: string;
  created_at: string;
}

const handler = async (req: Request): Promise<Response> => {
  console.log("🚨 [request-human-support] Function invoked!");
  
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const body: RequestHumanSupportRequest = await req.json();
    const { conversationId, userEmail, clientMessages } = body;
    console.log("📥 [request-human-support] Request body:", { conversationId, userEmail, messageCount: clientMessages?.length });

    // Validate inputs
    if (!conversationId || typeof conversationId !== 'string' || conversationId.length > 100) {
      return new Response(
        JSON.stringify({ error: 'Missing conversation ID' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (userEmail && !isValidEmail(userEmail)) {
      return new Response(
        JSON.stringify({ error: 'Invalid email address' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log("Processing human support request:", conversationId);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Only the conversation's own visitor (signed session), its widget's team
    // or the chat function may ask for a human. The gateway's JWT check does
    // not prove that: it accepts the public anon key.
    const caller = await authorizeConversationCaller(req, supabase as unknown as SupabaseDatabaseClient, conversationId);
    if (!caller.allowed) {
      console.warn("[request-human-support] access denied");
      return new Response(
        JSON.stringify({ error: 'Unauthorized', code: 'unauthorized' }),
        { status: 403, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Buckets keyed on verified identity, so changing network headers does not reset them.
    const limited = enforceRateLimits([
      { key: caller.via === 'visitor' ? `request-human-support:session:${caller.sessionId}` : null, config: RATE_LIMIT_PRESETS.STRICT },
      { key: `request-human-support:conversation:${conversationId}`, config: PER_CONVERSATION_LIMIT },
    ], widgetCorsHeaders);
    if (limited) return limited;

    // Check if conversation exists and human support not already requested
    const { data: existingConv, error: checkError } = await supabase
      .from("chat_conversations")
      .select("id, human_requested, widget_id, source_domain")
      .eq("id", conversationId)
      .maybeSingle();

    if (checkError || !existingConv) {
      return new Response(
        JSON.stringify({ error: 'Conversation not found' }),
        { status: 404, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Allow repeat requests - do not block if already requested
    if (existingConv.human_requested) {
      console.log("[request-human-support] Human support already requested previously - proceeding to re-notify");
    }

    // Update conversation to mark human requested
    const { error: updateError } = await supabase
      .from("chat_conversations")
      .update({
        human_requested: true,
        human_requested_at: new Date().toISOString(),
      })
      .eq("id", conversationId);

    if (updateError) {
      console.error("Error updating conversation:", updateError);
      throw new Error("Failed to update conversation");
    }

    // Normalize and find widget by domain
    let widgetId = existingConv.widget_id;
    let widgetConfig: WidgetNotifyConfig | null = null;
    
    if (!widgetId && existingConv.source_domain) {
      // Normalize domain like create-conversation does
      const normalizedDomain = existingConv.source_domain
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/:\d+$/, '')
        .replace(/\/.*$/, '');
      
      console.log('[request-human-support] Looking up widget for domain:', normalizedDomain);
      
      // Try multiple domain variants - include email notification preferences.
      // The stored domain originally came from a browser, so it is only placed
      // in the filter when it is a plain hostname (no filter syntax, no wildcards).
      const { data: widget } = !isSafeHostname(normalizedDomain) ? { data: null } : await supabase
        .from("widget_configurations")
        .select("id, owner_user_id, admin_email, domain, email_notifications_enabled, email_human_support_requests, lead_recipient_email, white_label, brand_name, ai_name, email_from_name, email_from_address, email_reply_to")
        .or(`domain.ilike.${normalizedDomain},domain.ilike.www.${normalizedDomain}`)
        .maybeSingle();
      
      if (widget) {
        widgetId = widget.id;
        widgetConfig = widget;
        console.log('[request-human-support] Found widget:', widgetId);
        // Update conversation with widget_id
        await supabase
          .from("chat_conversations")
          .update({ widget_id: widget.id })
          .eq("id", conversationId);
      } else {
        console.log('[request-human-support] No widget found for domain:', normalizedDomain);
      }
    } else if (widgetId) {
      // Fetch widget configuration including email notification preferences
      const { data: widget } = await supabase
        .from("widget_configurations")
        .select("id, owner_user_id, admin_email, domain, email_notifications_enabled, email_human_support_requests, lead_recipient_email, white_label, brand_name, ai_name, email_from_name, email_from_address, email_reply_to")
        .eq("id", widgetId)
        .maybeSingle();
      
      if (widget) {
        widgetConfig = widget;
        console.log('[request-human-support] Using existing widget:', widgetId);
      }
    }

    // Upsert support session if widget found (prevents duplicates)
    // IMPORTANT: When re-requesting support after resolution, reset status to pending
    let insertedSession: { id: string; created_at: string; last_requested_at: string; status: string } | null = null;
    if (widgetId) {
      // First check if a session already exists
      const { data: existingSession } = await supabase
        .from("support_sessions")
        .select("id, status, created_at")
        .eq("conversation_id", conversationId)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      
      if (existingSession) {
        // Session exists - update it to pending (re-open if resolved)
        console.log('[request-human-support] Existing session found:', existingSession.id, 'status:', existingSession.status);
        
        const updateData: Record<string, unknown> = {
          status: 'pending',
          last_requested_at: nowIso,
          resolved_at: null, // Clear resolved timestamp
          admin_user_id: null, // Clear assigned agent so it goes back to queue
          updated_at: nowIso,
        };
        
        if (userEmail) {
          updateData.user_email = userEmail;
        }
        
        const { data: updatedSession, error: updateError } = await supabase
          .from("support_sessions")
          .update(updateData)
          .eq("id", existingSession.id)
          .select('id, created_at, last_requested_at, status')
          .single();

        if (updateError) {
          console.error("[request-human-support] CRITICAL: Error updating session to pending:", updateError);
          // Throw so we don't silently continue with stale session state
          throw new Error(`Failed to re-open session: ${updateError.message}`);
        }
        
        insertedSession = updatedSession;
        console.log('[request-human-support] ✅ Re-opened session:', insertedSession.id, 
          'previous status:', existingSession.status, '-> pending');
        
        // Verify the update actually took effect
        const { data: verifySession } = await supabase
          .from("support_sessions")
          .select("id, status")
          .eq("id", existingSession.id)
          .single();
        console.log('[request-human-support] Verified session state:', verifySession?.status);
      } else {
        // No existing session - create new one
        const insertData: Record<string, unknown> = {
          conversation_id: conversationId,
          widget_id: widgetId,
          status: 'pending',
          last_requested_at: nowIso,
        };
        
        if (userEmail) {
          insertData.user_email = userEmail;
        }
        
        const { data: newSession, error: insertError } = await supabase
          .from("support_sessions")
          .insert(insertData)
          .select('id, created_at, last_requested_at, status')
          .single();

        if (insertError) {
          console.error("[request-human-support] CRITICAL: Error creating session:", insertError);
          throw new Error(`Failed to create session: ${insertError.message}`);
        }
        
        insertedSession = newSession;
        console.log('[request-human-support] ✅ Created new session:', insertedSession.id, 
          'for conversation:', conversationId, 'email:', userEmail);
      }
    }

    // Fetch conversation details
    const { data: conversation, error: convError } = await supabase
      .from("chat_conversations")
      .select("*")
      .eq("id", conversationId)
      .single();

    if (convError || !conversation) {
      console.error("Error fetching conversation:", convError);
      throw new Error("Conversation not found");
    }

    // Fetch all messages
    const { data: messages, error: messagesError } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (messagesError) {
      console.error("Error fetching messages:", messagesError);
      throw new Error("Failed to fetch messages");
    }

    // Prepare messages source: prefer DB, fall back to client-provided messages
    const sourceMessages: TranscriptMessage[] = (messages && messages.length > 0)
      ? messages
      : (clientMessages?.map((m) => ({
          role: m.role,
          content: m.content,
          created_at: m.created_at || new Date().toISOString(),
        })) || []);

    // Calculate conversation metrics
    const visitorMessages = sourceMessages.filter((m) => m.role === 'user').length;
    const aiMessages = sourceMessages.filter((m) => m.role === 'assistant').length;
    let conversationDuration = 'N/A';

    if (sourceMessages.length > 1) {
      const firstMsg = new Date(sourceMessages[0].created_at);
      const lastMsg = new Date(sourceMessages[sourceMessages.length - 1].created_at);
      const durationMin = Math.round((lastMsg.getTime() - firstMsg.getTime()) / 1000 / 60);
      conversationDuration = durationMin > 0 ? `${durationMin} min` : 'Less than 1 min';
    }

    // Format messages as HTML
    const formattedMessages = sourceMessages.length > 0
      ? sourceMessages.map((msg) => {
          const timestamp = new Date(msg.created_at).toLocaleString();
          const roleLabel = msg.role === 'user' ? '👤 Visitor' : '🤖 AI Assistant';
          const backgroundColor = msg.role === 'user' ? '#f3f4f6' : '#dbeafe';

          return `
            <div style="margin-bottom: 15px; padding: 12px; background: ${backgroundColor}; border-radius: 8px;">
              <div style="font-weight: bold; color: #374151; margin-bottom: 5px;">
                ${roleLabel} <span style="font-weight: normal; font-size: 12px; color: #6b7280;">${timestamp}</span>
              </div>
              <div style="color: #1f2937; white-space: pre-wrap;">${escapeHtml(msg.content)}</div>
            </div>
          `;
        }).join('')
      : '';

    // Warning if no messages
    const conversationContent = sourceMessages.length > 0
      ? formattedMessages
      : `
        <div style="background: #fef3c7; padding: 15px; border-radius: 8px; border-left: 4px solid #f59e0b;">
          <strong style="color: #92400e;">⚠️ No conversation history available</strong>
          <p style="color: #78350f; margin-top: 8px;">
            The visitor requested human support immediately without chatting with the AI first.
          </p>
          <p style="color: #78350f; margin-top: 8px;">
            <strong>Action:</strong> Contact the visitor at their provided email to understand their needs.
          </p>
        </div>
      `;

    // Use correct base URL for support dashboard
    const appBase = 'https://zerohassle.ai';
    const supportDashboardUrl = `${appBase}/support-dashboard?session=${insertedSession?.id ?? ''}&conversation=${conversationId}`;

    // Check if email notifications are enabled for human support requests
    const emailEnabled = widgetConfig?.email_notifications_enabled !== false;
    const humanSupportEmailEnabled = widgetConfig?.email_human_support_requests !== false;
    
    // Send to the widget's lead recipient, or SUPPORT_EMAIL when it has none,
    // plus the widget admin_email if configured and email enabled.
    const primaryRecipient: string = widgetConfig?.lead_recipient_email || supportEmail();
    const recipients = [primaryRecipient];
    if (widgetConfig?.admin_email && widgetConfig.admin_email !== primaryRecipient && emailEnabled && humanSupportEmailEnabled) {
      recipients.push(widgetConfig.admin_email);
    }

    // Check if this is a repeat request (more than 1 minute apart from creation)
    const isRepeatRequest = insertedSession && 
      new Date(insertedSession.last_requested_at).getTime() > 
      new Date(insertedSession.created_at).getTime() + 60000;

    console.log("📧 [request-human-support] Is repeat request:", isRepeatRequest);
    console.log("📧 [request-human-support] Preparing to send email to:", recipients);
    console.log("📧 [request-human-support] Reply-to:", userEmail);
    const resendKey = Deno.env.get("RESEND_API_KEY");
    console.log("📧 [request-human-support] RESEND_API_KEY configured:", !!resendKey);
    console.log("📧 [request-human-support] RESEND_API_KEY length:", resendKey?.length || 0);

    if (!resendKey) {
      console.error("❌ [request-human-support] RESEND_API_KEY is not configured!");
      throw new Error("Email service not configured. Please contact administrator.");
    }

    // Send email notification
    console.log("📧 [request-human-support] About to send email...");
    try {
      const emailResponse = await resend.emails.send({
        from: emailSenderFor(widgetConfig, defaultFrom("ZeroHassle Support")).from,
        to: recipients,
        replyTo: (userEmail && isValidEmail(userEmail)) ? userEmail : undefined,
        subject: isRepeatRequest 
          ? `🔔 Support Requested AGAIN - ${sourceMessages.length} message${sourceMessages.length !== 1 ? 's' : ''}`
          : `🆘 Human Support Requested - ${sourceMessages.length} message${sourceMessages.length !== 1 ? 's' : ''}`,
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 24px; border-radius: 12px 12px 0 0; text-align: center;">
            <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto; margin-bottom: 12px;" />
            <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 700;">
              ${isRepeatRequest ? '🔔 Support Requested Again' : '🆘 Human Support Requested'}
            </h1>
          </div>
          <div style="padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
            </h1>
          ${isRepeatRequest ? `
            <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 12px; margin: 16px 0;">
              <strong>⚠️ Repeat Request</strong><br>
              Customer has requested support again. Original request was made earlier.
            </div>
          ` : ''}
          
          <div style="background: #fef3c7; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
            <strong style="color: #92400e;">⚠️ Action Required:</strong> A website visitor has requested to speak with a human.
            <br/><br/>
            <strong>Requested at:</strong> ${new Date().toLocaleString()}
            <br/>
            ${userEmail ? `<strong>Visitor Email:</strong> <a href="mailto:${userEmail}" style="color: #2563eb;">${userEmail}</a><br/>` : ''}
            <strong>Source Domain:</strong> ${conversation.source_domain || "Unknown"}
            <br/>
            <strong>Conversation ID:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 3px;">${conversationId}</code>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${supportDashboardUrl}" 
               style="display: inline-block; background: linear-gradient(135deg, #F58220 0%, #FF6B35 100%); color: white; padding: 16px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px; box-shadow: 0 4px 12px rgba(245, 130, 32, 0.3);">
              🚀 Jump to Support Dashboard
            </a>
          </div>

          <div style="background: #e0f2fe; padding: 12px; border-radius: 6px; margin: 15px 0; border-left: 3px solid #0ea5e9;">
            <strong style="color: #0c4a6e;">📊 Conversation Metrics:</strong><br/>
            <div style="margin-top: 8px; color: #164e63;">
              <strong>Total Messages:</strong> ${messages?.length || 0}<br/>
              <strong>Visitor Messages:</strong> ${visitorMessages}<br/>
              <strong>AI Responses:</strong> ${aiMessages}<br/>
              <strong>Duration:</strong> ${conversationDuration}
            </div>
          </div>

          <h2 style="color: #374151; margin-top: 30px;">📜 Full Conversation History:</h2>
          <div style="background: #f9fafb; padding: 15px; border-radius: 8px; max-height: 600px; overflow-y: auto; border: 1px solid #e5e7eb;">
            ${conversationContent}
          </div>

          <div style="background: #dbeafe; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #3b82f6;">
            <strong style="color: #1e40af;">📋 How to Respond:</strong>
            <ul style="color: #1f2937; margin-top: 10px;">
              <li><strong>Review the full conversation above</strong> to understand the customer's needs</li>
              <li><strong>Click the button above</strong> to join the live chat directly in your dashboard</li>
              ${userEmail ? `<li><strong>Or reply to this email</strong> to contact the visitor at ${userEmail}</li>` : ''}
              <li>The visitor is waiting for your response - please respond within 5 minutes for best experience</li>
            </ul>
          </div>

          <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 12px;">
            💡 <strong>Pro Tip:</strong> The "Jump to Support Dashboard" button will take you directly to the pending chat request. All conversation history with the AI is preserved for your review.
            <br/><br/>
            This email was automatically generated by the ZeroHassle Chat Widget system.
          </div>
          </div>
        </div>
      `,
      });

      console.log("✅ [request-human-support] Email sent successfully! Response:", JSON.stringify(emailResponse));
    } catch (emailError) {
      console.error("❌ [request-human-support] Email send failed:", emailError);
      console.error("❌ [request-human-support] Email error details:", {
        message: errorMessage(emailError),
        statusCode: errorField(emailError, "statusCode"),
        name: errorField(emailError, "name")
      });
      
      // Continue execution even if email fails - support session is already created
      console.log("⚠️ [request-human-support] Continuing despite email failure - session created successfully");
    }

    // Send push notifications to agents/admins
    if (widgetId) {
      try {
        console.log("🔔 [request-human-support] Sending push notifications for widget:", widgetId);
        
        // Use deep-link route for cleaner URLs and better PWA handling
        const pushUrl = insertedSession?.id 
          ? `/open/session/${insertedSession.id}?conversation=${conversationId}`
          : `/support-dashboard?conversation=${conversationId}`;
        
        const pushPayload = {
          title: isRepeatRequest ? "🔔 Support Request (Again)" : "🆘 New Support Request",
          body: userEmail 
            ? `${userEmail} needs help on ${conversation.source_domain || "your site"}`
            : `A visitor on ${conversation.source_domain || "your site"} needs help`,
          icon: "/pwa-icon-192.png",
          badge: "/favicon.png",
          data: {
            sessionId: insertedSession?.id,
            conversationId,
            widgetId,
            url: pushUrl, // Relative URL for same-origin navigation
          },
          widgetId,
        };

        const pushResponse = await fetch(
          `${Deno.env.get("SUPABASE_URL")}/functions/v1/send-push-notification`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
            },
            body: JSON.stringify(pushPayload),
          }
        );

        const pushResult = await pushResponse.json();
        console.log("🔔 [request-human-support] Push notification result:", pushResult);

        // Send SMS/WhatsApp notifications via Twilio
        try {
          console.log("📱 [request-human-support] Sending Twilio notifications for widget:", widgetId);
          const twilioResponse = await fetch(
            `${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-agents-twilio`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
                ...internalAuthHeaders(),
              },
              body: JSON.stringify({
                widgetId,
                notificationType: 'new_request',
                message: `🆘 New support request${userEmail ? ` from ${userEmail}` : ''} on ${conversation.source_domain || "your site"}. ${sourceMessages.length} message(s) in conversation.`,
                conversationId,
              }),
            }
          );
          const twilioResult = await twilioResponse.json();
          console.log("📱 [request-human-support] Twilio notification result:", twilioResult);
        } catch (twilioError) {
          console.error("⚠️ [request-human-support] Twilio notification failed:", errorMessage(twilioError));
          // Continue - Twilio is optional enhancement
        }
      } catch (pushError) {
        console.error("⚠️ [request-human-support] Push notification failed:", errorMessage(pushError));
        // Continue - push is optional enhancement
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...widgetCorsHeaders,
      },
    });
  } catch (error) {
    console.error("❌ [request-human-support] ERROR:", error);
    console.error("❌ [request-human-support] Error message:", errorMessage(error));
    console.error("❌ [request-human-support] Error stack:", error instanceof Error ? error.stack : undefined);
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
