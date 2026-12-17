import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { verifyUserWidgetAccess } from "../_shared/security.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const { sessionId, content } = await req.json();

    if (!sessionId || typeof sessionId !== 'string') {
      throw new Error('Invalid sessionId');
    }
    if (!content || typeof content !== 'string' || content.length > 10000) {
      throw new Error('Invalid content');
    }

    const sanitizedContent = sanitizePlainText(content, 5_000);
    if (!sanitizedContent) {
      throw new Error('Content cannot be empty.');
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Backend not configured');
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey);

    const authResult = await requireAuth(req, {
      supabaseClient: authClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[agent-send-message] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const { user, token } = authResult;
    console.log('[agent-send-message] User authenticated:', user.id);

    const rateLimitKey = `agent-send:${user.id}`;
    const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    const denyResponse = () => corsErrorResponse('Session not found or access denied', 404, adminCorsHeaders);

    const { data: session, error: sessionError } = await userClient
      .from('support_sessions')
      .select(`
        id,
        conversation_id,
        status,
        widget_id
      `)
      .eq('id', sessionId)
      .maybeSingle();

    if (sessionError) {
      console.error('[agent-send-message] Error fetching session:', { error: sessionError?.message });
      return denyResponse();
    }

    if (!session) {
      console.warn('[agent-send-message] Session not found or inaccessible');
      return denyResponse();
    }

    console.log('[agent-send-message] Found session and validated access');

    const hasWidgetAccess = await verifyUserWidgetAccess(userClient, user.id, session.widget_id);

    if (!hasWidgetAccess) {
      console.warn('[agent-send-message] Access denied for session');
      return denyResponse();
    }

    // Insert message with service role (bypasses RLS)
    const { data: insertedMessage, error: insertError } = await userClient
      .from('chat_messages')
      .insert({
        conversation_id: session.conversation_id,
        role: 'assistant',
        content: sanitizedContent,
        is_human_agent: true,
        agent_user_id: user.id
      })
      .select('id, conversation_id, role, content, is_human_agent, agent_user_id, created_at')
      .single();

    if (insertError) {
      console.error('[agent-send-message] Insert error:', { error: insertError.message });
      throw new Error('Failed to insert message');
    }

    console.log('[agent-send-message] Message sent successfully');

    // Update last_agent_message_at on the support session
    const { error: updateSessionError } = await userClient
      .from('support_sessions')
      .update({ 
        last_agent_message_at: new Date().toISOString(),
        inactivity_offer_sent_at: null // Reset inactivity offer when agent sends a message
      })
      .eq('id', sessionId);

    if (updateSessionError) {
      console.error('[agent-send-message] Failed to update session:', { error: updateSessionError.message });
    }

    const responsePayload = {
      success: true, 
      message: insertedMessage,
      conversationId: session.conversation_id 
    };

    return corsResponse(responsePayload, {}, adminCorsHeaders);
  } catch (e) {
    console.error('[agent-send-message] Error:', { error: e instanceof Error ? e.message : 'Unknown error' });
    return corsErrorResponse(e instanceof Error ? e.message : 'Unknown error', 400, adminCorsHeaders);
  }
});
