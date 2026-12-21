import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateConversationAccess } from "../_shared/visitor-session.ts";
import { 
  widgetCorsHeaders, 
  handleCorsPreflightRequest,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
  corsResponse,
  corsErrorResponse,
} from "../_shared/cors.ts";
import { 
  normalizeDomain, 
  extractRequestDomain, 
  verifyUserWidgetAccess,
  domainsMatch,
} from "../_shared/security.ts";
import { sanitizePlainText, stripPromptInjection } from "../_shared/validation.ts";

serve(async (req: Request) => {

  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest();
  }

  const corsHeaders = widgetCorsHeaders;

  try {
    const { 
      conversationId, 
      role, 
      content,
      attachment_url,
      attachment_name,
      attachment_type,
      attachment_size,
      clientMessageId,
    } = await req.json();
    const safeClientMessageId = typeof clientMessageId === "string" && /^[A-Za-z0-9_-]{8,100}$/.test(clientMessageId)
      ? clientMessageId : null;

    const requestDomain = extractRequestDomain(req);
    if (!requestDomain) {
      return corsErrorResponse("Missing widget domain header", 400, corsHeaders);
    }

    if (!conversationId || typeof conversationId !== "string") {
      return corsErrorResponse("conversationId is required", 400, corsHeaders);
    }

    if (!content || typeof content !== "string" || content.trim().length === 0) {
      return corsErrorResponse("content is required", 400, corsHeaders);
    }

    // Rate limit per IP + conversation to prevent spam
    const clientIP = getClientIP(req);
    const rateLimitKey = `widget-msg:${conversationId}:${clientIP}`;
    const rateLimitResponse = enforceRateLimit(
      req,
      RATE_LIMIT_PRESETS.WIDGET,
      corsHeaders,
      rateLimitKey
    );
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const normalizedRole = role === "assistant" ? "assistant" : "user";

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceKey) {
      console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env");
      return new Response(JSON.stringify({ error: "Server misconfiguration" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceKey);

    // Check if user is authenticated (admin/agent access)
    const authHeader = req.headers.get('authorization');
    let isAuthenticated = false;
    let authenticatedUserId: string | null = null;

    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const { data: { user }, error: userError } = await adminClient.auth.getUser(token);
        if (user && !userError) {
          isAuthenticated = true;
          authenticatedUserId = user.id;
          console.log('[widget-send-message] Authenticated user (redacted)');
        }
      } catch (authError) {
        console.log('[widget-send-message] Auth check failed:', authError instanceof Error ? authError.message : 'Unknown error');
      }
    }

    // For unauthenticated requests (visitors), validate session ownership
    if (!isAuthenticated) {
      const validation = await validateConversationAccess(req, conversationId, adminClient);
      if (!validation.valid) {
        console.log('[widget-send-message] Access denied (redacted)');
        return corsErrorResponse("Unauthorized", 403, corsHeaders);
      }
      // Visitors may only write their own messages. Assistant replies are
      // written by the chat function, agent replies by signed-in agents.
      if (role !== undefined && role !== null && role !== "user") {
        console.log('[widget-send-message] Visitor attempted a non-visitor role');
        return corsErrorResponse("Visitors can only send visitor messages", 403, corsHeaders);
      }
      console.log('[widget-send-message] Visitor session validated');
    }

    // Verify that conversation exists
    const { data: conversation, error: convErr } = await adminClient
      .from("chat_conversations")
      .select("id, widget_id, source_domain")
      .eq("id", conversationId)
      .maybeSingle();

    if (convErr) {
      console.error("Error checking conversation:", convErr);
    }

    if (!conversation) {
      return new Response(JSON.stringify({ error: "Conversation not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const normalizedConversationDomain = normalizeDomain(conversation.source_domain);
    if (normalizedConversationDomain && !domainsMatch(normalizedConversationDomain, requestDomain)) {
      return new Response(JSON.stringify({ error: "Domain mismatch" }), {
        status: 403,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (!conversation.widget_id) {
      return new Response(JSON.stringify({ error: "Conversation is not linked to a widget" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const { data: widgetConfig } = await adminClient
      .from('widget_configurations')
      .select('id, domain')
      .eq('id', conversation.widget_id)
      .maybeSingle();

    if (!widgetConfig) {
      return new Response(JSON.stringify({ error: "Widget not found for conversation" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    // Build allowed-domains list: primary domain field (may be comma-separated)
    // + all configured aliases in widget_domain_aliases.
    const allowedDomains = new Set<string>();
    if (widgetConfig.domain) {
      for (const d of String(widgetConfig.domain).split(',')) {
        const n = normalizeDomain(d);
        if (n) allowedDomains.add(n);
      }
    }
    const { data: aliasRows } = await adminClient
      .from('widget_domain_aliases')
      .select('domain')
      .eq('widget_id', widgetConfig.id);
    for (const row of aliasRows || []) {
      const n = normalizeDomain(row.domain);
      if (n) allowedDomains.add(n);
    }

    const domainAllowed = allowedDomains.size === 0
      || Array.from(allowedDomains).some((d) => domainsMatch(d, requestDomain));

    if (!domainAllowed) {
      console.log('[widget-send-message] Domain not allowed', {
        requestDomain,
        allowed: Array.from(allowedDomains),
      });
      return new Response(JSON.stringify({ error: "Conversation/widget mismatch for domain" }), {
        status: 403,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    if (isAuthenticated && authenticatedUserId) {
      const hasAccess = await verifyUserWidgetAccess(adminClient, authenticatedUserId, widgetConfig.id);
      if (!hasAccess) {
        return new Response(JSON.stringify({ error: "User cannot post to this widget" }), {
          status: 403,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }
    }

    const insertData: Record<string, unknown> = {
      conversation_id: conversationId,
      role: normalizedRole,
      content: sanitizePlainText(stripPromptInjection(content.toString()), 8000),
    };

    if (safeClientMessageId && normalizedRole === "user") {
      insertData.client_message_id = safeClientMessageId;
      // Idempotent retry: the same visitor message is never stored twice.
      const { data: existing } = await adminClient
        .from("chat_messages")
        .select("id, role, content, created_at, attachment_url, attachment_name, attachment_type, attachment_size")
        .eq("conversation_id", conversationId)
        .eq("client_message_id", safeClientMessageId)
        .maybeSingle();
      if (existing) {
        return new Response(JSON.stringify({ ok: true, message: existing, duplicate: true }), {
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }
    }

    if (attachment_url) {
      insertData.attachment_url = attachment_url;
      insertData.attachment_name = attachment_name;
      insertData.attachment_type = attachment_type;
      insertData.attachment_size = attachment_size;
    }

    const { data: inserted, error } = await adminClient
      .from("chat_messages")
      .insert(insertData)
      .select("id, role, content, created_at, attachment_url, attachment_name, attachment_type, attachment_size")
      .maybeSingle();

    if (error) {
      console.error("Insert error:", error);
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    // If this is a visitor message (role: user), check for an active support session
    // and update it + send push notification to agents
    if (normalizedRole === "user") {
      try {
        // Find active support session for this conversation
        const { data: session } = await adminClient
          .from("support_sessions")
          .select("id, widget_id, status")
          .eq("conversation_id", conversationId)
          .in("status", ["pending", "active"])
          .maybeSingle();

        if (session) {
          console.log("[widget-send-message] Found active session, updating and notifying:", session.id);
          
          // Update the session's updated_at and increment unread_count
          await adminClient
            .from("support_sessions")
            .update({ 
              updated_at: new Date().toISOString(),
              // The session row above is read without unread_count, so this
              // has always stored 1; kept as is to preserve behaviour.
              unread_count: 1
            })
            .eq("id", session.id);

          // Get conversation source domain for notification
          const { data: convData } = await adminClient
            .from("chat_conversations")
            .select("source_domain")
            .eq("id", conversationId)
            .maybeSingle();

          // Check notification preferences for all agents of this widget
          const { data: prefs } = await adminClient
            .from("agent_notification_preferences")
            .select("user_id, notify_first_message_only, bundle_notifications, bundle_interval_minutes, quiet_hours_enabled, quiet_hours_start, quiet_hours_end, quiet_hours_timezone")
            .eq("widget_id", session.widget_id);

          // Get current unread count to check if this is first message
          const { data: sessionData } = await adminClient
            .from("support_sessions")
            .select("unread_count, last_notified_at")
            .eq("id", session.id)
            .single();

          const isFirstMessage = (sessionData?.unread_count ?? 1) <= 1;
          const lastNotified = sessionData?.last_notified_at ? new Date(sessionData.last_notified_at) : null;
          const now = new Date();

          // Build list of users to exclude from notification
          const excludeUserIds: string[] = [];
          prefs?.forEach((pref) => {
            // Check first message only preference
            if (pref.notify_first_message_only && !isFirstMessage) {
              excludeUserIds.push(pref.user_id);
              return;
            }
            // Check bundle preference
            if (pref.bundle_notifications && lastNotified) {
              const minsSinceLast = (now.getTime() - lastNotified.getTime()) / 60000;
              if (minsSinceLast < pref.bundle_interval_minutes) {
                excludeUserIds.push(pref.user_id);
                return;
              }
            }
            // Check quiet hours (simplified - just check hour)
            if (pref.quiet_hours_enabled) {
              const hour = now.getHours();
              const start = parseInt(pref.quiet_hours_start?.split(":")[0] || "22");
              const end = parseInt(pref.quiet_hours_end?.split(":")[0] || "8");
              const inQuietHours = start > end 
                ? (hour >= start || hour < end) 
                : (hour >= start && hour < end);
              if (inQuietHours) {
                excludeUserIds.push(pref.user_id);
              }
            }
          });

          // Update last_notified_at
          await adminClient
            .from("support_sessions")
            .update({ last_notified_at: now.toISOString() })
            .eq("id", session.id);

          // Send push notification to agents
          const pushPayload = {
            title: "💬 New Message",
            body: `Visitor sent a message${convData?.source_domain ? ` on ${convData.source_domain}` : ""}`,
            icon: "/pwa-icon-192.png",
            badge: "/favicon.png",
            data: {
              sessionId: session.id,
              conversationId,
              widgetId: session.widget_id,
              url: `/support-dashboard?session=${session.id}`,
            },
            widgetId: session.widget_id,
            excludeUserIds: excludeUserIds.length > 0 ? excludeUserIds : undefined,
          };

          // Fire and forget - don't wait for push notification
          fetch(
            `${supabaseUrl}/functions/v1/send-push-notification`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${serviceKey}`,
              },
              body: JSON.stringify(pushPayload),
            }
          ).catch(err => console.error("[widget-send-message] Push notification error:", err));
        }
      } catch (sessionError) {
        // Don't fail the message send if session update fails
        console.error("[widget-send-message] Error updating session/sending push:", sessionError);
      }
    }

    return new Response(JSON.stringify({ ok: true, message: inserted }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (e) {
    console.error("widget-send-message exception:", e);
    return new Response(JSON.stringify({ error: "Unexpected error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
});