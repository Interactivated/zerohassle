import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { sanitizePlainText, stripPromptInjection } from "../_shared/validation.ts";
import { findInaccessibleWidgets } from "../_shared/security.ts";

function validateConversationIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && 
         ids.length > 0 && 
         ids.length <= 50 && // Reasonable limit
         ids.every((id: unknown) => typeof id === 'string' && id.length > 0);
}

function validateAnalysisType(type: string): boolean {
  return ['sentiment', 'most_asked', 'commonalities', 'analytics', 'custom'].includes(type);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `chat-analytics:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    );

    const authResult = await requireAuth(req, {
      supabaseClient: supabaseClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[chat-analytics] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    console.log('[chat-analytics] User authenticated:', user.id);

    const { conversationIds, analysisType, customQuery } = await req.json();

    if (!validateConversationIds(conversationIds)) {
      return corsErrorResponse('Invalid conversation IDs. Must be non-empty array of strings with max 50 items.', 400, adminCorsHeaders);
    }

    if (!validateAnalysisType(analysisType)) {
      return corsErrorResponse('Invalid analysis type', 400, adminCorsHeaders);
    }

    if (analysisType === 'custom' && (!customQuery || typeof customQuery !== 'string' || customQuery.length > 1000)) {
      return corsErrorResponse('Custom query is required and must be under 1000 characters', 400, adminCorsHeaders);
    }

    const sanitizedCustomQuery = analysisType === 'custom' 
      ? stripPromptInjection(sanitizePlainText(customQuery, 1000))
      : null;

    console.log('[chat-analytics] Processing analytics request');

    // Safety net: restrict analytics to conversations whose visitor source_domain
    // is in the widget's current allowlist. This mirrors the Chat Logs UI and
    // ensures foreign-domain (sandbox/staging/historical) chats can never be
    // analyzed even if the client submits their IDs.
    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );
    const { data: convRows } = await serviceClient
      .from('chat_conversations')
      .select('id, widget_id, source_domain')
      .in('id', conversationIds);

    // Tenant check: every selected conversation must belong to a widget this
    // user works on (owner, agent, assigned user) or the user is an admin.
    // One foreign conversation refuses the whole request, before any message
    // is read or sent to the AI.
    const deniedWidgets = await findInaccessibleWidgets(
      serviceClient,
      user.id,
      (convRows || []).map((c: { widget_id: string | null }) => c.widget_id),
    );
    if (deniedWidgets.length > 0) {
      console.warn('[chat-analytics] Access denied', { userId: user.id, deniedWidgets: deniedWidgets.length });
      return corsErrorResponse('You do not have access to one or more of the selected conversations', 403, adminCorsHeaders);
    }

    const normalize = (d: string | null | undefined) =>
      (d || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');

    const allowlistCache = new Map<string, Set<string>>();
    const allowedIds: string[] = [];
    for (const c of convRows || []) {
      if (!c.widget_id) continue;
      let allow = allowlistCache.get(c.widget_id);
      if (!allow) {
        const { data: domains } = await serviceClient
          .rpc('get_widget_allowlisted_domains', { _widget_id: c.widget_id });
        allow = new Set(((domains as string[] | null) || []).map(normalize));
        allowlistCache.set(c.widget_id, allow);
      }
      const dn = normalize(c.source_domain);
      if (dn && allow.has(dn)) allowedIds.push(c.id);
    }

    if (allowedIds.length === 0) {
      return corsResponse({
        analysis: 'No conversations from currently whitelisted domains were found in your selection. Adjust the widget domain allowlist or pick conversations from whitelisted domains.',
        conversationCount: 0,
        messageCount: 0,
      }, {}, adminCorsHeaders);
    }
    console.log(`[chat-analytics] Allowlist filter: ${allowedIds.length}/${conversationIds.length} conversations kept`);

    // Fetch all messages from allowlisted conversations only.
    // Use serviceClient (service role) — authorization was already enforced
    // upstream by requireAuth + the per-widget access and allowlist checks. Using the
    // anon-key client here would run under RLS as anonymous and return 0 rows.
    const { data: messages, error: messagesError } = await serviceClient
      .from('chat_messages')
      .select('role, content, created_at, conversation_id')
      .in('conversation_id', allowedIds)
      .order('created_at', { ascending: true });

    if (messagesError) {
      console.error('[chat-analytics] Error fetching messages:', { error: messagesError.message });
      return corsErrorResponse('Failed to fetch messages', 500, adminCorsHeaders);
    }

    console.log(`[chat-analytics] Fetched ${messages?.length ?? 0} messages for analysis`);

    if (!messages || messages.length === 0) {
      return corsResponse({
        analysis: 'No message content was found for the selected conversations. They may be empty or awaiting the first exchange.',
        conversationCount: allowedIds.length,
        messageCount: 0,
        skippedCount: conversationIds.length - allowedIds.length,
      }, {}, adminCorsHeaders);
    }

    // Prepare data for AI analysis
    const conversationData = messages?.map(m => 
      `[${m.role === 'user' ? 'VISITOR' : 'AI'}]: ${m.content}`
    ).join('\n\n');

    let systemPrompt = '';
    let userPrompt = '';

    switch (analysisType) {
      case 'sentiment':
        systemPrompt = 'You are an expert at analyzing customer sentiment in conversations. Analyze the overall sentiment, tone, and customer satisfaction level.';
        userPrompt = `Analyze the sentiment across these ${allowedIds.length} conversation(s). Provide:\n1. Overall sentiment (positive/neutral/negative)\n2. Key emotional themes\n3. Customer satisfaction indicators\n4. Areas of concern or frustration\n5. Positive highlights\n\nConversations:\n${conversationData}`;
        break;
      
      case 'most_asked':
        systemPrompt = 'You are an expert at identifying patterns and frequently asked questions in customer conversations.';
        userPrompt = `Identify the most frequently asked questions or topics across these ${allowedIds.length} conversation(s). List:\n1. Top 10 most common questions or concerns\n2. Frequency estimate for each\n3. Categories or themes\n\nConversations:\n${conversationData}`;
        break;
      
      case 'commonalities':
        systemPrompt = 'You are an expert at identifying patterns, trends, and common themes in customer conversations.';
        userPrompt = `Identify commonalities and patterns across these ${allowedIds.length} conversation(s). Provide:\n1. Common pain points or challenges\n2. Recurring topics or themes\n3. Similar questions or concerns\n4. Customer behavior patterns\n5. Product or service gaps identified\n\nConversations:\n${conversationData}`;
        break;
      
      case 'analytics':
        systemPrompt = 'You are an expert data analyst specializing in customer conversation analytics.';
        userPrompt = `Provide comprehensive analytics for these ${allowedIds.length} conversation(s):\n1. Average conversation length\n2. Response time patterns\n3. Resolution rate indicators\n4. Customer engagement level\n5. Topic distribution\n6. Key insights and recommendations\n\nConversations:\n${conversationData}`;
        break;
      
      case 'custom':
        systemPrompt = 'You are an expert customer conversation analyst. Answer the user\'s specific question about these conversations with detailed insights.';
        userPrompt = `User Question: ${sanitizedCustomQuery}\n\nAnalyze these ${allowedIds.length} conversation(s) to answer this question:\n\nConversations:\n${conversationData}`;
        break;
      
      default:
        return corsErrorResponse('Invalid analysis type', 400, adminCorsHeaders);
    }

    // Call Lovable AI
    const lovableApiKey = Deno.env.get('LOVABLE_API_KEY');
    if (!lovableApiKey) {
      console.error('LOVABLE_API_KEY not configured');
      return corsErrorResponse('AI service not configured', 500, adminCorsHeaders);
    }

    console.log('Calling Lovable AI for analysis...');

    const aiResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${lovableApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: 2000,
      }),
    });

    if (!aiResponse.ok) {
      const errorText = await aiResponse.text();
      console.error('[chat-analytics] AI API error:', { error: errorText });
      return corsErrorResponse('AI analysis failed', 500, adminCorsHeaders);
    }

    const aiData = await aiResponse.json();
    const analysis = aiData.choices[0]?.message?.content || 'No analysis available';

    console.log('[chat-analytics] Analysis completed successfully');

    return corsResponse({ 
      analysis,
      conversationCount: allowedIds.length,
      messageCount: messages?.length || 0,
      skippedCount: conversationIds.length - allowedIds.length,
    }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[chat-analytics] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return corsErrorResponse(errorMessage, 500, adminCorsHeaders);
  }
});
