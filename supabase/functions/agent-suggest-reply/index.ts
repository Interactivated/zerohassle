import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import {
  adminCorsHeaders,
  handleCorsPreflightRequest,
  corsResponse,
  corsErrorResponse,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
} from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import { sanitizePlainText, stripPromptInjection } from "../_shared/validation.ts";

const CRISIS_PATTERNS: RegExp[] = [
  /\b(suicide|suicidal)\b/i,
  /\bkill (myself|me)\b/i,
  /\b(end|take) (my )?(own )?life\b/i,
  /\bself[- ]?harm(ing)?\b/i,
  /\bhurt myself\b/i,
  /\bi (want|wanna|am going) to die\b/i,
  /\bno reason to live\b/i,
  /\bcan'?t go on\b/i,
];

const detectCrisis = (text: string): boolean => {
  if (!text) return false;
  return CRISIS_PATTERNS.some((re) => re.test(text));
};

/** A knowledge document (or document chunk) returned by the similarity search. */
interface KnowledgeMatch {
  id?: string;
  file_name?: string | null;
  content?: string | null;
  source_type?: string | null;
  source_url?: string | null;
  similarity?: number | null;
}
interface ChunkMatch extends KnowledgeMatch { chunk_index?: number | null }
/** A CSV knowledge row returned by the similarity search. */
interface CsvMatch {
  file_name?: string | null;
  content_text?: string | null;
  row_data?: unknown;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  const clientIP = getClientIP(req);
  const rl = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, `agent-suggest:${clientIP}`);
  if (rl) return rl;

  try {
    const { conversationId } = await req.json();
    if (!conversationId || typeof conversationId !== "string") {
      return corsErrorResponse("Invalid conversationId", 400, adminCorsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (m, c) => console.warn("[agent-suggest-reply] Auth:", m, c),
    });
    if ("response" in authResult) return authResult.response;
    const user = authResult.user;

    const { data: conversation, error: convErr } = await supabase
      .from("chat_conversations")
      .select("id, widget_id")
      .eq("id", conversationId)
      .maybeSingle();

    if (convErr || !conversation) {
      return corsErrorResponse("Conversation not found", 404, adminCorsHeaders);
    }
    const widgetId = conversation.widget_id;

    const [{ data: isAdmin }, { data: ownsWidget }, { data: isAgent }, { data: isAssigned }] = await Promise.all([
      supabase.rpc("is_admin", { _user_id: user.id }),
      supabase.rpc("user_owns_widget", { _user_id: user.id, _widget_id: widgetId }),
      supabase.rpc("user_is_agent_for_widget", { _user_id: user.id, _widget_id: widgetId }),
      supabase.rpc("user_is_assigned_to_widget", { _user_id: user.id, _widget_id: widgetId }),
    ]);
    if (!(isAdmin || ownsWidget || isAgent || isAssigned)) {
      return corsErrorResponse("Forbidden", 403, adminCorsHeaders);
    }

    // Fetch widget config (for branding + custom embedding key)
    const { data: widgetConfig } = await supabase
      .from("widgets")
      .select("id, name, custom_ai_api_key, custom_ai_provider")
      .eq("id", widgetId)
      .maybeSingle();

    // Last 20 messages
    const { data: messagesRaw, error: msgErr } = await supabase
      .from("chat_messages")
      .select("role, content, is_human_agent, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (msgErr) throw msgErr;

    const messages = (messagesRaw || []).reverse();
    if (messages.length === 0) {
      return corsErrorResponse("No messages to draft from", 400, adminCorsHeaders);
    }

    // Latest visitor message = query
    const lastVisitor = [...messages].reverse().find((m) => m.role === "user");
    const query = lastVisitor?.content?.trim() || messages[messages.length - 1].content;
    const sanitizedQuery = stripPromptInjection(sanitizePlainText(query, 2000));

    const crisis = detectCrisis(query);

    // RAG retrieval
    let relevantDocs: KnowledgeMatch[] = [];
    let relevantCsv: CsvMatch[] = [];
    try {
      const queryEmbedding = await generateEmbedding(
        sanitizedQuery,
        widgetConfig?.custom_ai_api_key || null,
        widgetConfig?.custom_ai_provider || null,
      );
      if (queryEmbedding) {
        const [docRes, chunkRes, csvRes] = await Promise.all([
          supabase.rpc("match_knowledge_documents", {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetId,
            match_threshold: 0.25,
            match_count: 6,
          }),
          supabase.rpc("match_document_chunks", {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetId,
            match_threshold: 0.25,
            match_count: 8,
          }),
          supabase.rpc("match_csv_knowledge", {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetId,
            match_threshold: 0.25,
            match_count: 6,
          }),
        ]);
        if (!docRes.error && docRes.data) relevantDocs = docRes.data;
        if (!chunkRes.error && Array.isArray(chunkRes.data)) {
          const chunkDocs = (chunkRes.data as ChunkMatch[]).map((c) => ({
            id: `chunk:${c.id}`,
            file_name: `${c.file_name}${typeof c.chunk_index === "number" ? ` §${c.chunk_index}` : ""}`,
            content: c.content,
            source_type: c.source_type,
            source_url: c.source_url,
            similarity: c.similarity,
          }));
          relevantDocs = [...relevantDocs, ...chunkDocs].sort(
            (a, b) => (b.similarity || 0) - (a.similarity || 0),
          );
        }
        if (!csvRes.error && csvRes.data) relevantCsv = csvRes.data;
      }
    } catch (e) {
      console.warn("[agent-suggest-reply] RAG failed:", e instanceof Error ? e.message : e);
    }

    // Build KB context
    const topDocs = relevantDocs.slice(0, 5);
    const kbBlocks: string[] = [];
    for (const d of topDocs) {
      const url = d.source_url ? ` (${d.source_url})` : "";
      kbBlocks.push(`### ${d.file_name || "Knowledge"}${url}\n${(d.content || "").slice(0, 1200)}`);
    }
    for (const r of relevantCsv.slice(0, 5)) {
      const summary = r.content_text || JSON.stringify(r.row_data || {});
      kbBlocks.push(`### ${r.file_name || "Data"}\n${(summary || "").slice(0, 800)}`);
    }
    const kbContext = kbBlocks.length ? kbBlocks.join("\n\n---\n\n") : "(no relevant knowledge base entries found)";

    const sources = topDocs
      .filter((d) => d.source_url || d.file_name)
      .slice(0, 5)
      .map((d) => ({ title: d.file_name || "Knowledge", url: d.source_url || null }));

    const transcript = messages
      .map((m: { is_human_agent?: boolean | null; role: string; content: string }) => {
        const who = m.is_human_agent ? "Agent" : m.role === "user" ? "Visitor" : "AI Assistant";
        return `[${who}]: ${m.content}`;
      })
      .join("\n");

    const brand = widgetConfig?.name ? ` for ${widgetConfig.name}` : "";

    const baseSystem = `You are drafting a reply for a HUMAN support agent${brand} to review and edit before sending. Write as the human agent would — warm, concise, plain text, no markdown headings, no emojis unless warranted.
Rules:
- Ground every claim ONLY in the provided KNOWLEDGE BASE CONTEXT. If the context does not cover the question, say so honestly in one short sentence and suggest the agent take over (do not invent facts, URLs, prices, or policies).
- Do not impersonate the AI assistant; this is the human agent's voice.
- Keep it under ~120 words.
- Do not repeat the visitor's question back to them.
- If you need to flag something for the agent's eyes only (a caveat, missing info, action to take before sending), put it on its own line at the very end as: [NOTE TO AGENT: ...]. Never address the visitor inside that note.`;

    const crisisSystem = `\n\nSAFETY OVERRIDE — CRISIS SIGNAL DETECTED in the visitor's message.
Draft an empathetic, non-clinical response that:
1) Acknowledges the visitor's feelings briefly and without judgment.
2) Encourages them to reach out to a qualified professional or local emergency services NOW.
3) If the knowledge base contains relevant crisis lines or emergency contacts, include them verbatim; otherwise add a [NOTE TO AGENT: ...] line at the very end telling the agent to insert region-appropriate crisis line numbers before sending.
4) Does NOT provide medical, diagnostic, or therapeutic advice.
5) Stays short, human, and calm.`;

    const systemPrompt = crisis ? baseSystem + crisisSystem : baseSystem;

    const userPrompt = `CONVERSATION TRANSCRIPT:\n${transcript}\n\nKNOWLEDGE BASE CONTEXT:\n${kbContext}\n\nDraft the agent's next reply to the visitor's latest message.`;

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        stream: false,
      }),
    });

    if (!aiRes.ok) {
      if (aiRes.status === 429) return corsErrorResponse("Rate limit exceeded.", 429, adminCorsHeaders);
      if (aiRes.status === 402) return corsErrorResponse("AI credits exhausted.", 402, adminCorsHeaders);
      const t = await aiRes.text();
      console.error("[agent-suggest-reply] AI error", aiRes.status, t);
      return corsErrorResponse("AI draft failed", 500, adminCorsHeaders);
    }

    const aiData = await aiRes.json();
    const rawDraft = aiData.choices?.[0]?.message?.content?.trim() || "";

    // Extract [NOTE TO AGENT: ...] segments — keep them out of the message body
    const noteRegex = /\[NOTE TO AGENT:\s*([\s\S]*?)\]/gi;
    const notes: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = noteRegex.exec(rawDraft)) !== null) {
      const n = (m[1] || "").trim();
      if (n) notes.push(n);
    }
    const draft = rawDraft.replace(noteRegex, "").replace(/\n{3,}/g, "\n\n").trim();
    const agentNote = notes.join("\n\n");

    return corsResponse({ draft, sources, crisis, agentNote }, {}, adminCorsHeaders);
  } catch (e) {
    console.error("[agent-suggest-reply] Error:", e instanceof Error ? e.message : e);
    return corsErrorResponse(e instanceof Error ? e.message : "Unknown error", 500, adminCorsHeaders);
  }
});
