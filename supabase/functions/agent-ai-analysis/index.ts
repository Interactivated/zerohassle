import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { AgentAnalysisRequestSchema, sanitizePlainText, stripPromptInjection } from "../_shared/validation.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Prevent brute-force or excessive AI analysis requests (per IP)
  const clientIP = getClientIP(req);
  const rateLimitResponse = enforceRateLimit(
    req,
    RATE_LIMIT_PRESETS.STRICT,
    adminCorsHeaders,
    `agent-analysis:${clientIP}`,
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const parsedBody = AgentAnalysisRequestSchema.safeParse(await req.json());
    if (!parsedBody.success) {
      return corsErrorResponse('Invalid payload', 400, adminCorsHeaders);
    }

    const conversationId = parsedBody.data.conversationId;
    const sanitizedQuestion = stripPromptInjection(sanitizePlainText(parsedBody.data.question, 1000));
    const question = sanitizedQuestion.length > 0 ? sanitizedQuestion : 'No specific question provided';
    console.log('[agent-ai-analysis] Processing analysis request');

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[agent-ai-analysis] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;

    const { data: conversation, error: conversationError } = await supabase
      .from('chat_conversations')
      .select('id, widget_id')
      .eq('id', conversationId)
      .maybeSingle();

    if (conversationError || !conversation) {
      console.error('[agent-ai-analysis] Conversation not found or error:', { error: conversationError?.message });
      return corsErrorResponse('Conversation not found', 404, adminCorsHeaders);
    }

    const widgetId = conversation.widget_id;

    const [{ data: isAdmin }, { data: ownsWidget }, { data: isAgent }, { data: isAssigned }, { data: isSupportAgent }] = await Promise.all([
      supabase.rpc('is_admin', { _user_id: user.id }),
      supabase.rpc('user_owns_widget', { _user_id: user.id, _widget_id: widgetId }),
      supabase.rpc('user_is_agent_for_widget', { _user_id: user.id, _widget_id: widgetId }),
      supabase.rpc('user_is_assigned_to_widget', { _user_id: user.id, _widget_id: widgetId }),
      supabase.rpc('user_is_agent_for_widget', { _user_id: user.id, _widget_id: widgetId }),
    ]);

    const hasAccess = Boolean(isAdmin || ownsWidget || isAgent || isAssigned || isSupportAgent);

    if (!hasAccess) {
      console.warn('[agent-ai-analysis] User lacks access to conversation');
      return corsErrorResponse('Forbidden - no access to this conversation', 403, adminCorsHeaders);
    }

    const { data: messages, error: messagesError } = await supabase
      .from('chat_messages')
      .select('role, content, is_human_agent, created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });

    if (messagesError) {
      console.error('[agent-ai-analysis] Error fetching messages:', { error: messagesError.message });
      throw messagesError;
    }

    if (!messages || messages.length === 0) {
      return corsResponse({ analysis: 'No messages found in this conversation yet.' }, {}, adminCorsHeaders);
    }

    const conversationContext = messages.map(msg => {
      const sender = msg.is_human_agent ? 'Support Agent' : 
                     msg.role === 'user' ? 'Visitor' : 'AI Assistant';
      return `[${sender}]: ${msg.content}`;
    }).join('\n\n');

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY not configured');
    }

    const aiResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: `You are an AI assistant helping a support agent analyze a customer conversation. Provide helpful, actionable insights based on the conversation history. Be concise, professional, and focus on helping the agent provide better support.` },
          { role: 'user', content: `Here is the conversation history:\n\n${conversationContext}\n\nAgent's question: ${question}\n\nPlease provide a helpful analysis or answer.` }
        ],
        stream: false
      })
    });

    if (!aiResponse.ok) {
      if (aiResponse.status === 429) {
        return corsErrorResponse('Rate limit exceeded. Please try again in a moment.', 429, adminCorsHeaders);
      }
      if (aiResponse.status === 402) {
        return corsErrorResponse('AI credits exhausted. Please add credits to continue.', 402, adminCorsHeaders);
      }
      throw new Error('AI analysis failed');
    }

    const aiData = await aiResponse.json();
    const analysis = aiData.choices?.[0]?.message?.content || 'Unable to generate analysis.';

    return corsResponse({ analysis }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[agent-ai-analysis] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    return corsErrorResponse(error instanceof Error ? error.message : 'Unknown error', 500, adminCorsHeaders);
  }
});
