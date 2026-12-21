import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { authorizeSocketSubscription, legacyWidgetCompatEnabled } from "../_shared/visitor-session.ts";
import { table, rpc, type DbRpcClient, type Row } from "../_shared/types.ts";

// Cache for agent names and avatars to avoid repeated DB lookups
const agentCache: Map<string, { name: string; avatar_url: string | null }> = new Map();

// Helper function to fetch agent info
async function getAgentInfo(supabase: DbRpcClient, agentUserId: string): Promise<{ name: string; avatar_url: string | null }> {
  // Check cache first
  if (agentCache.has(agentUserId)) {
    return agentCache.get(agentUserId)!;
  }
  
  // Try support_agents table first
  const { data } = await table(supabase, 'support_agents')
    .select('name, avatar_url')
    .eq('user_id', agentUserId)
    .maybeSingle();
  const supportAgent = data as { name: string | null; avatar_url: string | null } | null;
  
  if (supportAgent?.name) {
    const info = { name: supportAgent.name, avatar_url: supportAgent.avatar_url };
    agentCache.set(agentUserId, info);
    return info;
  }
  
  // Fallback to RPC function
  const { data: agentName } = await rpc(supabase, 'get_agent_name', { agent_id: agentUserId });
  const info = { name: typeof agentName === 'string' && agentName ? agentName : 'Support Agent', avatar_url: null };
  agentCache.set(agentUserId, info);
  return info;
}

// Helper to enrich messages with agent info
async function enrichMessagesWithAgentInfo(supabase: DbRpcClient, messages: Row[]): Promise<Row[]> {
  const enriched = await Promise.all(messages.map(async (msg) => {
    if (typeof msg.agent_user_id === 'string' && msg.agent_user_id) {
      const agentInfo = await getAgentInfo(supabase, msg.agent_user_id);
      return {
        ...msg,
        agent_name: agentInfo.name,
        agent_avatar_url: agentInfo.avatar_url
      };
    }
    return { ...msg, agent_name: null, agent_avatar_url: null };
  }));
  return enriched;
}

serve(async (req) => {
  const { headers } = req;
  const upgradeHeader = headers.get("upgrade") || "";

  if (upgradeHeader.toLowerCase() !== "websocket") {
    return corsErrorResponse("Expected WebSocket connection", 400, adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (WebSocket connections are sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `widget-websocket:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.WIDGET, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const { socket, response } = Deno.upgradeWebSocket(req);
  
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  let conversationId: string | null = null;
  let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;

  socket.onopen = () => {
    console.log("[WebSocket] Client connected");
    socket.send(JSON.stringify({ type: "connected", message: "WebSocket connected" }));
  };

  socket.onmessage = async (event) => {
    try {
      const message = JSON.parse(event.data);
      console.log("[WebSocket] Received message type:", message.type);

      if (message.type === "subscribe" && message.conversationId) {
        // Sanitize conversationId
        const sanitizedConversationId = sanitizePlainText(message.conversationId, 100);

        // Only the visitor who owns the conversation may listen to it. The
        // signed session token arrives in the subscribe message (browsers
        // cannot set headers on WebSocket connections).
        const { data: owner } = await supabase
          .from('chat_conversations')
          .select('visitor_session_id')
          .eq('id', sanitizedConversationId)
          .maybeSingle();
        const allowed = owner !== null && await authorizeSocketSubscription(
          message.sessionToken,
          owner.visitor_session_id,
          { secret: Deno.env.get('VISITOR_SESSION_SECRET'), legacyCompat: legacyWidgetCompatEnabled() },
        );
        if (!allowed) {
          console.warn("[WebSocket] Subscription refused (redacted)");
          socket.send(JSON.stringify({ type: "error", error: "Unauthorized" }));
          socket.close(1008, "Unauthorized");
          return;
        }

        conversationId = sanitizedConversationId;
        console.log("[WebSocket] Subscribing to conversation (redacted)");

        // Fetch initial messages
        const { data: messages, error } = await supabase
          .from('chat_messages')
          .select('id, role, content, is_human_agent, created_at, agent_user_id, read_by_agent, read_at, attachment_url, attachment_name, attachment_type, attachment_size')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: true })
          .limit(200);

        if (!error && messages) {
          // Enrich messages with agent names and avatars
          const enrichedMessages = await enrichMessagesWithAgentInfo(supabase, messages);
          socket.send(JSON.stringify({
            type: "initial_messages",
            messages: enrichedMessages
          }));
        }

        // Set up realtime subscription
        realtimeChannel = supabase
          .channel(`ws-conversation:${conversationId}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'chat_messages',
              filter: `conversation_id=eq.${conversationId}`
            },
            async (payload) => {
              console.log("[WebSocket] ✅ New message from DB received:", JSON.stringify(payload.new));
              const newMsg = payload.new as Row;
              
              // Enrich with agent info if present
              const enrichedMsg: Row = { ...newMsg, agent_name: null, agent_avatar_url: null };
              if (typeof newMsg.agent_user_id === 'string' && newMsg.agent_user_id) {
                const agentInfo = await getAgentInfo(supabase, newMsg.agent_user_id);
                enrichedMsg.agent_name = agentInfo.name;
                enrichedMsg.agent_avatar_url = agentInfo.avatar_url;
              }
              
              socket.send(JSON.stringify({
                type: "new_message",
                message: enrichedMsg
              }));
              console.log("[WebSocket] ✅ Sent new_message event to client with agent_name:", enrichedMsg.agent_name);
            }
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'chat_messages',
              filter: `conversation_id=eq.${conversationId}`
            },
            (payload) => {
              console.log("[WebSocket] Message update (read receipt):", payload.new);
              const updatedMsg = payload.new as Row;
              if (updatedMsg.read_by_agent) {
                socket.send(JSON.stringify({
                  type: "message_read",
                  messageId: updatedMsg.id,
                  read_at: updatedMsg.read_at
                }));
              }
            }
          )
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'support_sessions',
              filter: `conversation_id=eq.${conversationId}`
            },
            (payload) => {
              console.log("[WebSocket] Session update:", payload.new);
              socket.send(JSON.stringify({
                type: "session_update",
                session: payload.new
              }));
            }
          )
          .subscribe((status) => {
            console.log("[WebSocket] Subscription status:", status);
          });
      } else if (message.type === "unsubscribe") {
        if (realtimeChannel) {
          await supabase.removeChannel(realtimeChannel);
          realtimeChannel = null;
          conversationId = null;
          console.log("[WebSocket] Unsubscribed from conversation");
        }
      }
    } catch (error) {
      console.error("[WebSocket] Error processing message:", error);
      socket.send(JSON.stringify({
        type: "error",
        error: error instanceof Error ? error.message : "Unknown error"
      }));
    }
  };

  socket.onclose = async () => {
    console.log("[WebSocket] Client disconnected");
    if (realtimeChannel) {
      await supabase.removeChannel(realtimeChannel);
    }
  };

  socket.onerror = (error) => {
    console.error("[WebSocket] Error:", error);
  };

  return response;
});
