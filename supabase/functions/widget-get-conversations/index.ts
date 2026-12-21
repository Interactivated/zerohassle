import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateVisitorSession } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

const corsHeaders = widgetCorsHeaders;

interface ConversationSummary {
  id: string;
  title?: string;
  lastMessage: string;
  lastMessageTime: string;
  agentName?: string;
  agentAvatar?: string;
  isHumanAgent: boolean;
  isResolved: boolean;
  unreadCount: number;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `widget-get-conversations:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.WIDGET, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { widgetId } = await req.json();

    if (!widgetId) {
      return corsErrorResponse("widgetId is required", 400, corsHeaders);
    }

    // SECURITY FIX: Validate visitor session cryptographically from headers
    // instead of trusting the body-provided visitorSessionId
    const validatedSessionId = await validateVisitorSession(req);
    
    if (!validatedSessionId) {
      console.log('[widget-get-conversations] Invalid or missing session token');
      return new Response(
        JSON.stringify({ error: "Unauthorized - valid session token required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch all conversations for this visitor using the validated session ID
    console.log('[widget-get-conversations] Fetching conversations for validated visitor:', validatedSessionId.substring(0, 8) + '...');

    const { data: conversations, error: convError } = await supabase
      .from('chat_conversations')
      .select(`
        id,
        title,
        created_at,
        human_requested,
        human_requested_at
      `)
      .eq('widget_id', widgetId)
      .eq('visitor_session_id', validatedSessionId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (convError) {
      console.error('[widget-get-conversations] Error fetching conversations:', convError);
      return new Response(
        JSON.stringify({ error: "Failed to fetch conversations" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!conversations || conversations.length === 0) {
      return new Response(
        JSON.stringify({ conversations: [], agents: [] }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const conversationIds = conversations.map(c => c.id);

    // Fetch latest message for each conversation
    const summaries: ConversationSummary[] = [];
    const agentSet = new Map<string, { id: string; name: string; avatar_url?: string }>();

    for (const conv of conversations) {
      // Get the latest message
      const { data: messages, error: msgError } = await supabase
        .from('chat_messages')
        .select('id, content, role, is_human_agent, agent_user_id, created_at')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: false })
        .limit(1);

      if (msgError || !messages || messages.length === 0) continue;

      const lastMessage = messages[0];

      // Check if there's a support session and its status
      const { data: session } = await supabase
        .from('support_sessions')
        .select('status, admin_user_id')
        .eq('conversation_id', conv.id)
        .single();

      const isResolved = session?.status === 'resolved';

      // Get agent info if applicable
      let agentName: string | undefined;
      let agentAvatar: string | undefined;

      if (lastMessage.is_human_agent && lastMessage.agent_user_id) {
        const { data: agent } = await supabase
          .from('support_agents')
          .select('id, name, avatar_url, user_id')
          .eq('user_id', lastMessage.agent_user_id)
          .single();

        if (agent) {
          agentName = agent.name;
          agentAvatar = agent.avatar_url || undefined;
          agentSet.set(agent.user_id, {
            id: agent.user_id,
            name: agent.name,
            avatar_url: agent.avatar_url || undefined,
          });
        }
      }

      // Count unread messages (messages from agent that visitor hasn't seen)
      // For now, we'll just count recent agent messages as unread
      const { count: unreadCount } = await supabase
        .from('chat_messages')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', conv.id)
        .eq('role', 'assistant')
        .eq('is_human_agent', true)
        .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()); // Last 24 hours

      summaries.push({
        id: conv.id,
        title: (conv as { title?: string | null }).title || undefined,
        lastMessage: lastMessage.content.substring(0, 100) + (lastMessage.content.length > 100 ? '...' : ''),
        lastMessageTime: lastMessage.created_at,
        agentName,
        agentAvatar,
        isHumanAgent: lastMessage.is_human_agent || false,
        isResolved,
        unreadCount: unreadCount || 0,
      });
    }

    // Sort by last message time
    summaries.sort((a, b) => new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime());

    // Convert agent set to array
    const agents = Array.from(agentSet.values());

    console.log(`[widget-get-conversations] Found ${summaries.length} conversations, ${agents.length} agents`);

    return new Response(
      JSON.stringify({ 
        conversations: summaries,
        agents
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (error) {
    console.error('[widget-get-conversations] Error:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
