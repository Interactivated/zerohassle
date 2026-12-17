import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateConversationAccess } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

const corsHeaders = widgetCorsHeaders;

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `widget-get-messages:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.WIDGET, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { conversationId } = await req.json();

    console.log('[widget-get-messages] Fetching messages for conversation (redacted)');

    if (!conversationId) {
      return corsErrorResponse('conversationId is required', 400, corsHeaders);
    }

    // Create service role client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Check if user is authenticated (admin/agent access)
    const authHeader = req.headers.get('authorization');
    let isAuthenticated = false;
    
    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const { data: { user }, error: userError } = await supabase.auth.getUser(token);
        if (user && !userError) {
          isAuthenticated = true;
          console.log('[widget-get-messages] Authenticated user:', user.id);
        }
      } catch (authError) {
        console.log('[widget-get-messages] Auth check failed:', authError);
      }
    }

    // For unauthenticated requests, validate visitor session ownership
    if (!isAuthenticated) {
      const validation = await validateConversationAccess(req, conversationId, supabase);
      if (!validation.valid) {
        console.log('[widget-get-messages] Access denied:', validation.error);
        return new Response(
          JSON.stringify({ error: 'Unauthorized' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      console.log('[widget-get-messages] Visitor session validated:', validation.sessionId?.substring(0, 8) + '...');
    } else {
      console.log('[widget-get-messages] Authenticated user access granted');
    }

    // Fetch messages
    const { data: messages, error } = await supabase
      .from('chat_messages')
      .select('id, role, content, is_human_agent, agent_user_id, created_at, read_by_agent, read_at, attachment_url, attachment_name, attachment_type, attachment_size')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(200);

    if (error) {
      console.error('[widget-get-messages] Error fetching messages:', error);
      return new Response(
        JSON.stringify({ error: error.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch agent names and avatars for messages with agent_user_id
    const agentUserIds = [...new Set(
      (messages || [])
        .filter(m => m.agent_user_id)
        .map(m => m.agent_user_id)
    )];

    const agentNames: Record<string, string> = {};
    const agentAvatars: Record<string, string | null> = {};

    if (agentUserIds.length > 0) {
      // First check support_agents table
      const { data: supportAgents } = await supabase
        .from('support_agents')
        .select('user_id, name, avatar_url')
        .in('user_id', agentUserIds);

      if (supportAgents) {
        for (const agent of supportAgents) {
          agentNames[agent.user_id] = agent.name;
          agentAvatars[agent.user_id] = agent.avatar_url;
        }
      }

      // For any remaining IDs, try to get names from the database function
      const missingIds = agentUserIds.filter(id => !agentNames[id]);
      for (const userId of missingIds) {
        const { data: agentName } = await supabase.rpc('get_agent_name', { agent_id: userId });
        if (agentName) {
          agentNames[userId] = agentName;
        }
      }
    }

    // Enrich messages with agent names and avatars
    const enrichedMessages = (messages || []).map(msg => ({
      ...msg,
      agent_name: msg.agent_user_id ? (agentNames[msg.agent_user_id] || 'Support Agent') : null,
      agent_avatar_url: msg.agent_user_id ? (agentAvatars[msg.agent_user_id] || null) : null
    }));

    // Fetch conversation metadata
    const { data: conversation } = await supabase
      .from('chat_conversations')
      .select('human_requested, widget_id')
      .eq('id', conversationId)
      .single();

    // Fetch support session status for this conversation
    let sessionStatus: string | null = null;
    let sessionResolved = false;
    let sessionReopened = false;
    if (conversation?.widget_id) {
      const { data: supportSession } = await supabase
        .from('support_sessions')
        .select('status, resolved_at, last_requested_at, created_at')
        .eq('conversation_id', conversationId)
        .maybeSingle();
      
      if (supportSession) {
        sessionStatus = supportSession.status;
        sessionResolved = supportSession.status === 'resolved';
        
        // A session is "reopened" if it was previously resolved but is now pending/active
        // We detect this if last_requested_at is after resolved_at
        if (supportSession.resolved_at && supportSession.last_requested_at) {
          const resolvedAt = new Date(supportSession.resolved_at).getTime();
          const lastRequestedAt = new Date(supportSession.last_requested_at).getTime();
          sessionReopened = lastRequestedAt > resolvedAt && (supportSession.status === 'pending' || supportSession.status === 'active');
        }
      }
    }

    // Check if widget has knowledge base configured
    let hasKnowledgeBase = false;
    if (conversation?.widget_id) {
      // Check for CSV knowledge data
      const { data: csvData } = await supabase
        .from('csv_knowledge_data')
        .select('id')
        .eq('widget_id', conversation.widget_id)
        .limit(1);
      
      if (csvData && csvData.length > 0) {
        hasKnowledgeBase = true;
      } else {
        // Check for knowledge documents
        const { data: knowledgeDocs } = await supabase
          .from('knowledge_documents')
          .select('id')
          .eq('widget_id', conversation.widget_id)
          .limit(1);
        
        if (knowledgeDocs && knowledgeDocs.length > 0) {
          hasKnowledgeBase = true;
        }
      }
    }

    console.log('[widget-get-messages] Successfully fetched', enrichedMessages?.length || 0, 'messages, hasKnowledgeBase:', hasKnowledgeBase, 'sessionStatus:', sessionStatus, 'sessionReopened:', sessionReopened);

    return new Response(
      JSON.stringify({ 
        messages: enrichedMessages || [],
        meta: {
          humanRequested: conversation?.human_requested || false,
          widgetId: conversation?.widget_id || null,
          hasKnowledgeBase,
          sessionStatus,
          sessionResolved,
          sessionReopened
        }
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[widget-get-messages] Unexpected error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
