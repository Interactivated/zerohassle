// Strategist booking recap: when schedule_callback fires, summarize the chat
// for the widget's lead recipient via Resend. Idempotent per conversation via chat_conversations.recap_sent_at.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { authorizeConversationCaller } from "../_shared/conversation-access.ts";
import { errorMessage } from "../_shared/errors.ts";
import { widgetCorsHeaders } from "../_shared/cors.ts";
import { escapeHtml } from "../_shared/html.ts";
import { resolveRecapRecipient, resolveRecapSender } from "./recipients.ts";

// The widget calls this from the browser with its signed visitor session, so
// the session header must be allowed in the preflight.
const corsHeaders = widgetCorsHeaders;

interface RecapPayload {
  conversationId: string;
  widgetId?: string;
  triggerReason?: string;
}

/** The pre-call brief the model extracts from the transcript. */
interface RecapExtraction {
  lead_name: string | null;
  lead_email: string | null;
  what_they_want: string;
  current_stage: string;
  main_challenge: string;
  urgency_level: string;
  quality_signals: string[];
  key_statements: string[];
  risks: string[];
  opportunities: string[];
  first_call_angle: string;
  lead_quality: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { conversationId, widgetId, triggerReason }: RecapPayload = await req.json();
    if (!conversationId) {
      return new Response(JSON.stringify({ error: "conversationId required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // The recap contains the full transcript: only the chat function itself,
    // the conversation's visitor, or the widget's team may trigger it.
    const caller = await authorizeConversationCaller(req, supabase, String(conversationId));
    if (!caller.allowed) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Idempotency: skip if already sent for this conversation
    const { data: convo, error: convoErr } = await supabase
      .from("chat_conversations")
      .select("id, recap_sent_at, source_domain, widget_id")
      .eq("id", conversationId)
      .maybeSingle();

    if (convoErr || !convo) {
      console.error("[recap] conversation lookup failed", convoErr);
      return new Response(JSON.stringify({ error: "conversation not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (convo.recap_sent_at) {
      console.log("[recap] already sent at", convo.recap_sent_at, "— skipping");
      return new Response(JSON.stringify({ status: "skipped", reason: "already_sent" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch full transcript
    const { data: messages, error: msgErr } = await supabase
      .from("chat_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    if (msgErr || !messages || messages.length === 0) {
      console.warn("[recap] no messages found");
      return new Response(JSON.stringify({ status: "skipped", reason: "no_messages" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const transcript = messages
      .map((m) => `${m.role === "user" ? "Visitor" : "Strategist"}: ${m.content}`)
      .join("\n\n");

    // Call Lovable AI for structured extraction
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");
    let extracted: RecapExtraction = {
      lead_name: null,
      lead_email: null,
      what_they_want: triggerReason || "Not specified",
      current_stage: "unknown",
      main_challenge: "Not specified",
      urgency_level: "medium",
      quality_signals: [],
      key_statements: [],
      risks: [],
      opportunities: [],
      first_call_angle: "Open by clarifying scope and current stage.",
      lead_quality: "Medium",
    };

    if (lovableKey) {
      try {
        const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${lovableKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            messages: [
              {
                role: "system",
                content:
                  "You analyze chat transcripts between a Product Strategist bot and a website visitor who has just triggered a calendar booking. Extract a structured pre-call brief for Roy (the strategist who will take the call). Be concise, honest, and specific. If the visitor was vague, say so plainly. Use verbatim quotes where useful.",
              },
              {
                role: "user",
                content: `Analyze this strategist chat and produce a pre-call brief. The visitor just opened the calendar booking link.\n\nTRANSCRIPT:\n${transcript}\n\nReturn structured data via the extract_lead_recap tool.`,
              },
            ],
            tools: [
              {
                type: "function",
                function: {
                  name: "extract_lead_recap",
                  description: "Extract a structured pre-call brief from a strategist chat",
                  parameters: {
                    type: "object",
                    properties: {
                      lead_name: {
                        type: "string",
                        description: "Visitor's name if mentioned in chat, otherwise null",
                      },
                      lead_email: {
                        type: "string",
                        description: "Visitor's email if mentioned in chat, otherwise null (HubSpot will capture on booking confirm)",
                      },
                      what_they_want: {
                        type: "string",
                        description: "One-sentence summary of what they want to build, fix, or solve",
                      },
                      current_stage: {
                        type: "string",
                        description: "idea / MVP / live & scaling / broken / improving existing / unknown",
                      },
                      main_challenge: {
                        type: "string",
                        description: "The single biggest challenge or open question they have",
                      },
                      urgency_level: {
                        type: "string",
                        enum: ["low", "medium", "high"],
                        description: "low = exploratory, medium = real project, high = urgent / blocked / agency stuck",
                      },
                      quality_signals: {
                        type: "array",
                        items: { type: "string" },
                        description: "Concrete signals of seriousness: budget hints, timelines, team size, named tech, named competitors, deadlines",
                      },
                      key_statements: {
                        type: "array",
                        items: { type: "string" },
                        description: "1-3 verbatim visitor quotes that define the conversation",
                      },
                      risks: {
                        type: "array",
                        items: { type: "string" },
                        description: "Things Roy should be cautious about — vague scope, unrealistic budget, tire-kicker signals, etc.",
                      },
                      opportunities: {
                        type: "array",
                        items: { type: "string" },
                        description: "Angles Roy can leverage — clear pain point, named technology we excel at, urgency, prior bad experience with another agency, etc.",
                      },
                      first_call_angle: {
                        type: "string",
                        description: "1-2 sentences: what should Roy open the call with to build immediate trust and momentum",
                      },
                      lead_quality: {
                        type: "string",
                        enum: ["High", "Medium", "Low"],
                        description: "High = clear use case + budget/timeline signals + urgency. Medium = real project but vague. Low = exploratory tire-kicker.",
                      },
                    },
                    required: [
                      "what_they_want",
                      "current_stage",
                      "main_challenge",
                      "urgency_level",
                      "quality_signals",
                      "key_statements",
                      "risks",
                      "opportunities",
                      "first_call_angle",
                      "lead_quality",
                    ],
                    additionalProperties: false,
                  },
                },
              },
            ],
            tool_choice: { type: "function", function: { name: "extract_lead_recap" } },
          }),
        });

        if (aiResp.ok) {
          const aiJson = await aiResp.json();
          const toolCall = aiJson.choices?.[0]?.message?.tool_calls?.[0];
          if (toolCall?.function?.arguments) {
            extracted = { ...extracted, ...JSON.parse(toolCall.function.arguments) };
          }
        } else {
          console.error("[recap] AI gateway error", aiResp.status, await aiResp.text());
        }
      } catch (e) {
        console.error("[recap] AI extraction failed", e);
      }
    }

    // Build email
    const shortProblem = (extracted.what_they_want || "lead").slice(0, 60);
    const subject = `[${extracted.lead_quality}] New strategist booking — ${shortProblem}`;

    const renderList = (items: string[] | undefined, emptyText = "None captured") =>
      items && items.length
        ? `<ul style="margin:6px 0 0;padding-left:20px;">${items
            .map((s) => `<li style="margin:4px 0;">${escapeHtml(s)}</li>`)
            .join("")}</ul>`
        : `<em style="color:#9ca3af;">${emptyText}</em>`;

    const quotesHtml =
      extracted.key_statements && extracted.key_statements.length
        ? `<ul style="margin:6px 0 0;padding-left:20px;">${extracted.key_statements
            .map((q: string) => `<li style="margin:4px 0;">"${escapeHtml(q)}"</li>`)
            .join("")}</ul>`
        : `<em style="color:#9ca3af;">None captured</em>`;

    const transcriptHtml = messages
      .map((m) => {
        const who = m.role === "user" ? "Visitor" : "Strategist";
        const bg = m.role === "user" ? "#f3f4f6" : "#e0f2fe";
        return `<div style="margin:8px 0;padding:10px;background:${bg};border-radius:6px;"><strong>${who}:</strong><br>${escapeHtml(
          m.content
        ).replace(/\n/g, "<br>")}</div>`;
      })
      .join("");

    const qualityColor =
      extracted.lead_quality === "High"
        ? "#16a34a"
        : extracted.lead_quality === "Low"
        ? "#dc2626"
        : "#f59e0b";

    const urgencyColor =
      extracted.urgency_level === "high"
        ? "#dc2626"
        : extracted.urgency_level === "low"
        ? "#6b7280"
        : "#f59e0b";

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:680px;margin:0 auto;color:#1f2937;">
        <div style="background:linear-gradient(135deg,#1E3A8A,#22C55E);padding:20px;border-radius:8px 8px 0 0;color:#fff;">
          <h2 style="margin:0;">📞 New Strategist Booking</h2>
          <p style="margin:6px 0 0;opacity:0.9;">Calendar trigger fired — pre-call brief below.</p>
        </div>
        <div style="padding:20px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 8px 8px;">
          <div style="margin-bottom:16px;">
            <span style="display:inline-block;padding:4px 12px;background:${qualityColor};color:#fff;border-radius:4px;font-weight:bold;margin-right:8px;">
              Lead Quality: ${escapeHtml(extracted.lead_quality)}
            </span>
            <span style="display:inline-block;padding:4px 12px;background:${urgencyColor};color:#fff;border-radius:4px;font-weight:bold;">
              Urgency: ${escapeHtml(extracted.urgency_level || "medium")}
            </span>
          </div>

          <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
            <tr><td style="padding:6px 0;color:#6b7280;width:140px;">Lead Name</td><td><strong>${extracted.lead_name ? escapeHtml(extracted.lead_name) : "<em>not mentioned</em>"}</strong></td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Email</td><td><strong>${extracted.lead_email ? escapeHtml(extracted.lead_email) : "<em>not mentioned (HubSpot will capture)</em>"}</strong></td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Source domain</td><td>${escapeHtml(convo.source_domain || "—")}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Conversation ID</td><td><code style="font-size:11px;">${escapeHtml(conversationId)}</code></td></tr>
          </table>

          <h3 style="margin-top:20px;border-bottom:2px solid #e5e7eb;padding-bottom:6px;">Summary</h3>
          <table style="width:100%;border-collapse:collapse;">
            <tr><td style="padding:6px 0;color:#6b7280;width:180px;vertical-align:top;">What they want</td><td>${escapeHtml(extracted.what_they_want || "—")}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Current stage</td><td><strong>${escapeHtml(extracted.current_stage || "—")}</strong></td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Main challenge</td><td>${escapeHtml(extracted.main_challenge || "—")}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Quality signals</td><td>${renderList(extracted.quality_signals)}</td></tr>
          </table>

          <h3 style="margin-top:20px;border-bottom:2px solid #e5e7eb;padding-bottom:6px;">Conversation notes</h3>
          <p style="color:#6b7280;margin:12px 0 4px;font-weight:bold;">Key statements (verbatim):</p>
          ${quotesHtml}
          <p style="color:#6b7280;margin:12px 0 4px;font-weight:bold;">Risks:</p>
          ${renderList(extracted.risks)}
          <p style="color:#6b7280;margin:12px 0 4px;font-weight:bold;">Opportunities:</p>
          ${renderList(extracted.opportunities)}

          <h3 style="margin-top:20px;border-bottom:2px solid #e5e7eb;padding-bottom:6px;">Suggested first call angle</h3>
          <p style="background:#fef3c7;padding:12px;border-radius:6px;margin:8px 0 0;">${escapeHtml(extracted.first_call_angle || "—")}</p>

          <h3 style="margin-top:24px;border-bottom:2px solid #e5e7eb;padding-bottom:6px;">Full transcript</h3>
          ${transcriptHtml}

          <p style="color:#9ca3af;font-size:11px;margin-top:24px;">
            ⚠️ This is an intent signal — the visitor opened the calendar link but may not have completed the booking in HubSpot.
            Lead quality and urgency are AI-judged from chat tone and may be inaccurate.
          </p>
        </div>
      </div>
    `;

    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) {
      console.error("[recap] RESEND_API_KEY missing");
      return new Response(JSON.stringify({ error: "email service not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Recipient: the tenant's lead recipient, else the installation-wide
    // STRATEGIST_RECAP_TO secret, else the widget's admin address.
    const recapWidgetId = convo.widget_id || widgetId;
    let widgetRecipients: { lead_recipient_email?: string | null; admin_email?: string | null } | null = null;
    if (recapWidgetId) {
      const { data: wc } = await supabase.from("widget_configurations").select("lead_recipient_email, admin_email").eq("id", recapWidgetId).maybeSingle();
      widgetRecipients = wc;
    }
    const recapTo = resolveRecapRecipient(widgetRecipients, Deno.env.get("STRATEGIST_RECAP_TO"));
    if (!recapTo) {
      console.error("[recap] no recipient configured (lead_recipient_email, STRATEGIST_RECAP_TO or admin_email)");
      return new Response(JSON.stringify({ error: "no recap recipient configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const recapBrand = await loadEmailBrand(supabase, recapWidgetId);
    const resend = new Resend(resendKey);
    const sendResult = await resend.emails.send({
      from: recapBrand.from(resolveRecapSender(Deno.env.get("STRATEGIST_RECAP_FROM"))),
      ...(recapBrand.replyTo ? { reply_to: recapBrand.replyTo } : {}),
      to: [recapTo],
      subject,
      html,
    });

    if (sendResult.error) {
      console.error("[recap] resend error", sendResult.error);
      return new Response(JSON.stringify({ error: sendResult.error.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Mark as sent (idempotency)
    await supabase
      .from("chat_conversations")
      .update({ recap_sent_at: new Date().toISOString() })
      .eq("id", conversationId);

    console.log("[recap] sent to", recapTo, "id:", sendResult.data?.id);

    return new Response(
      JSON.stringify({ status: "sent", emailId: sendResult.data?.id, leadQuality: extracted.lead_quality }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("[recap] fatal", e);
    return new Response(JSON.stringify({ error: errorMessage(e) || "unknown" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
