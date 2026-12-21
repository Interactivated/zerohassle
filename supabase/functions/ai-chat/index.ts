import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { 
  widgetCorsHeaders, 
  handleCorsPreflightRequest,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
} from "../_shared/cors.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import {
  sanitizeKnowledgeText,
  isUnsafeContent,
  sanitizePlainText,
} from "../_shared/validation.ts";

import { computeSupportStatus } from "../_shared/supportSchedule.ts";
import {
  isWhiteLabel, brandNameOf, privacyUrlOf, buildConsentNotice, AFFIRM_REGEX, extractVisitorEmails,
  sanitizeBrandLeaks, filterToolsForTenant, shouldSanitizeBrand, resolveVisitorLang, ticketCreatedText, resolvePersona, brandDisclosureOf, asksAboutProvider, schedulingAvailableFor, isHubspotLink,
  fillEmailArg as fillEmailArgPure, buildKnownEmailBlock, buildWhiteLabelBlock,
} from "../_shared/tenantBranding.ts";
import { withTurnTracking } from "./turns.ts";
import { withConversationAccess } from "./access.ts";
import type {
  ChatHistoryMessage, CsvKnowledgeRow, Dynamic, GeminiPart, KnowledgeDoc, RestoredTickets, ToolCall, ToolDefinition,
} from "./types.ts";

const corsHeaders = widgetCorsHeaders;
const LEGACY_DEFAULT_CALENDAR = 'https://meetings.hubspot.com/roy117/zerohassle';

// Build a normalized URL Set for O(1) lookups including trailing-slash variants.
// Called once per request — avoids O(n) iteration inside every regex match.
function buildNormalizedUrlSet(validUrls: Set<string>): Set<string> {
  const normalized = new Set<string>();
  for (const url of validUrls) {
    normalized.add(url);
    // Add both with and without trailing slash for instant lookup
    if (url.endsWith('/')) {
      normalized.add(url.slice(0, -1));
    } else {
      normalized.add(url + '/');
    }
  }
  return normalized;
}

function isUrlVerified(url: string, normalizedSet: Set<string>): boolean {
  const clean = url.replace(/[.,;]+$/, '');
  return normalizedSet.has(clean) || normalizedSet.has(url);
}

// Post-process AI responses to strip hallucinated URLs that aren't in the verified registry.
// This is a CODE-LEVEL enforcement — much more reliable than prompt instructions alone.
// Returns { sanitized: string, strippedCount: number }
// Universally legitimate booking/scheduling host roots that must never be stripped,
// even if they aren't in the per-widget verifiedUrls registry. These are intentional
// outbound links emitted by the schedule_callback tool and similar flows.
const BOOKING_HOST_ALLOWLIST = [
  'meetings.hubspot.com',
  'meetings-eu1.hubspot.com',
  'meetings-na1.hubspot.com',
  'calendly.com',
  'cal.com',
];

function isBookingUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return BOOKING_HOST_ALLOWLIST.some(allowed => host === allowed || host.endsWith('.' + allowed));
  } catch {
    return false;
  }
}

function sanitizeResponseUrlsBase(response: string, validUrls: Set<string>): { sanitized: string; strippedCount: number } {
  if (!response || validUrls.size === 0) return { sanitized: response, strippedCount: 0 };

  // Build normalized set once — all subsequent lookups are O(1)
  const normalized = buildNormalizedUrlSet(validUrls);
  let strippedCount = 0;

  // Step 1: Handle nested image-link pattern: [![alt](img_url)](product_url)
  // Both the img_url and product_url must be validated.
  // We process these first so the inner img_url is NOT caught by the bare URL regex.
  const imageProductLinkRegex = /\[!\[([^\]]*)\]\((https?:\/\/[^)]+)\)\]\((https?:\/\/[^)]+)\)/g;
  let sanitized = response.replace(imageProductLinkRegex, (match, altText, imgUrl, productUrl) => {
    const imgOk = isUrlVerified(imgUrl, normalized);
    const productOk = isUrlVerified(productUrl, normalized);
    if (productOk && imgOk) return match; // Both valid — keep as-is
    if (productOk && !imgOk) {
      // Product URL is real but image URL is bad — degrade to text link
      console.log(`[ai-chat] Image URL not verified, degrading to text link: ${imgUrl.substring(0, 80)}`);
      strippedCount++;
      return `[${altText}](${productUrl})`;
    }
    // Product URL is hallucinated — strip entirely
    console.log(`[ai-chat] Stripped hallucinated product+image URL: ${productUrl.substring(0, 80)}`);
    strippedCount++;
    return altText || match;
  });

  // Step 2: Handle regular markdown links: [text](url)  and  ![alt](url)
  const markdownLinkRegex = /!?\[([^\]]*)\]\((https?:\/\/[^)]+)\)/g;
  sanitized = sanitized.replace(markdownLinkRegex, (match, linkText, url) => {
    if (isUrlVerified(url, normalized) || isBookingUrl(url)) return match;
    console.log(`[ai-chat] Stripped hallucinated URL: ${url.substring(0, 80)}`);
    strippedCount++;
    return linkText || match;
  });

  // Step 3: Strip remaining bare URLs not in verified set
  // Use a negative lookbehind to avoid re-processing URLs already inside markdown ()
  const bareUrlRegex = /(?<!\]\()(?<!\()(https?:\/\/[^\s<>")\]]+)/g;
  sanitized = sanitized.replace(bareUrlRegex, (url) => {
    if (isUrlVerified(url, normalized) || isBookingUrl(url)) return url;
    console.log(`[ai-chat] Stripped bare hallucinated URL: ${url.substring(0, 80)}`);
    strippedCount++;
    return '*(link removed — please browse the website directly)*';
  });

  return { sanitized, strippedCount };
}

// Fire-and-forget: log a hallucination event to the database for monitoring
function logHallucinationEvent(
  supabase: SupabaseClient,
  widgetId: string | null,
  conversationId: string | null,
  eventType: 'url_stripped' | 'zero_rag' | 'low_confidence' | 'brand_leak',
  opts: {
    urlsStrippedCount?: number;
    ragResultsCount?: number;
    maxSimilarityScore?: number | null;
    querySnippet?: string;
    model?: string | null;
  }
) {
  if (!widgetId) return; // Only log for known widgets
  (async () => {
    try {
      await supabase.from('hallucination_logs').insert({
        widget_id: widgetId,
        conversation_id: conversationId || null,
        event_type: eventType,
        urls_stripped_count: opts.urlsStrippedCount ?? 0,
        rag_results_count: opts.ragResultsCount ?? 0,
        max_similarity_score: opts.maxSimilarityScore ?? null,
        query_snippet: opts.querySnippet ? opts.querySnippet.substring(0, 120) : null,
        model: opts.model || null,
      });
    } catch (err) {
      console.error('[ai-chat] Failed to log hallucination event:', err);
    }
  })();
}

// Fire-and-forget: generates a conversation title without blocking the response
function generateTitleInBackground(
  supabase: SupabaseClient, conversationId: string, history: ChatHistoryMessage[], message: string,
  apiUrl: string, apiKey: string, model: string
) {
  (async () => {
    try {
      const { data: convData } = await supabase
        .from('chat_conversations').select('title').eq('id', conversationId).single();
      if (convData?.title) return;
      
      const firstUserMessage = history.find((m) => m.role === 'user')?.content || message;
      const resp = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, max_tokens: 20, temperature: 0.3,
          messages: [
            { role: 'system', content: 'Generate a very short title (3-5 words max) summarizing this chat topic. Return ONLY the title, no quotes, no explanation.' },
            { role: 'user', content: `First message: "${firstUserMessage.substring(0, 200)}"` }
          ],
        }),
      });
      if (resp.ok) {
        const d = await resp.json();
        const title = d.choices?.[0]?.message?.content?.trim().replace(/^["']|["']$/g, '');
        if (title && title.length <= 50) {
          await supabase.from('chat_conversations').update({ title }).eq('id', conversationId);
          console.log('[ai-chat] Set conversation title:', title);
        }
      }
    } catch (e) { console.error('[ai-chat] Background title error:', e); }
  })();
}

const handleChat = async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest();
  }

  // Apply rate limiting to prevent abuse. The address comes from trusted proxy
  // headers (not a caller-supplied x-forwarded-for); per-session and
  // per-conversation buckets are enforced in access.ts.
  const clientIP = getClientIP(req);
  const rateLimitKey = `ai-chat:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.AI_CHAT, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Captured for the GDPR consent audit log (used inside lead-capture dispatch sites).
  const userAgentHeader = req.headers.get('user-agent') || '';

  const reqStart = Date.now();
  const perfMark = (label: string) => console.log(`[ai-chat][perf] +${Date.now() - reqStart}ms ${label}`);

  // Per-request tenant context (set once the widget config is resolved).
  // White-label tenants get a brand-leak safety net on every reply before it is persisted.
  const tenantCtx: { cfg: Dynamic; supabase: SupabaseClient | null; conversationId: string | null; message: string } = { cfg: null, supabase: null, conversationId: null, message: '' };
  const sanitizeResponseUrls = (response: string, validUrls: Set<string>): { sanitized: string; strippedCount: number } => {
    const base = sanitizeResponseUrlsBase(response || '', validUrls);
    if (!tenantCtx.cfg || !shouldSanitizeBrand(tenantCtx.cfg, tenantCtx.message)) return base;
    const { text, fired } = sanitizeBrandLeaks(base.sanitized, brandNameOf(tenantCtx.cfg));
    if (fired && tenantCtx.supabase) {
      logHallucinationEvent(tenantCtx.supabase, tenantCtx.cfg?.id || null, tenantCtx.conversationId, 'brand_leak', {
        urlsStrippedCount: 0, ragResultsCount: 0, maxSimilarityScore: null, querySnippet: tenantCtx.message, model: 'n/a',
      });
    }
    return { sanitized: text, strippedCount: base.strippedCount };
  };

  try {
    let systemPrompt = "";
    let csvKnowledge = "";
    let driveKnowledge = "";
    let knowledgeSection = "";
    let hasKnowledgeToSearch = false;
    let urlRegistrySection = "";
    const verifiedUrls = new Set<string>(); // Shared across response paths for post-processing
    // Hallucination monitoring counters (populated after RAG + sanitization)
    let ragCsvCount = 0;
    let ragDocCount = 0;
    let maxSimilarity: number | null = null;
    const { message, conversationId, domain, widgetId: providedWidgetId } = await req.json();
    tenantCtx.conversationId = conversationId || null;
    tenantCtx.message = typeof message === 'string' ? message : '';
    console.log('[ai-chat] Processing chat request');
    perfMark('request parsed');

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY is not configured');
    }

    // Initialize Supabase client with service role key to bypass RLS
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    tenantCtx.supabase = supabase;

    // GDPR consent audit helper. The visitor grants consent verbally in the
    // chat (the AI is hard-blocked from calling lead-capture tools without it).
    // We log an auditable row here whenever data is actually dispatched so we
    // have a timestamp + IP record beyond the conversation transcript.
    const logLeadCaptureConsent = async (
      consentType: 'lead_capture_callback' | 'lead_capture_email_recap',
    ) => {
      try {
        const { error } = await supabase.from('consent_records').insert({
          consent_type: consentType,
          version: '2026-04-28',
          consented: true,
          consented_at: new Date().toISOString(),
          ip_address: clientIP,
          user_agent: userAgentHeader.slice(0, 500),
          user_id: null,
        });
        if (error) console.error('[ai-chat] consent log error:', error);
      } catch (e) {
        console.error('[ai-chat] consent log failed:', e);
      }
    };

    // GDPR consent gate (code-level enforcement).
    // Consent is sticky per conversation: once granted (either via the
    // persisted `chat_conversations.consent_granted_at` flag, or by an
    // affirmative reply detected in message history), we treat it as
    // granted for the rest of the session and persist the flag so we
    // never re-prompt the visitor for consent again.
    let _consentCache: boolean | null = null;
    const hasExplicitConsent = async (): Promise<boolean> => {
      if (_consentCache !== null) return _consentCache;
      if (!conversationId) { _consentCache = false; return false; }
      try {
        // 1) Sticky flag on the conversation row.
        const { data: convo } = await supabase
          .from('chat_conversations')
          .select('consent_granted_at, consent_notice_at')
          .eq('id', conversationId)
          .maybeSingle();
        if (convo?.consent_granted_at) {
          _consentCache = true;
          return true;
        }

        // 2) Fallback: scan messages for an affirmative reply AFTER the
        //    most recent consent notice. If found, persist the sticky flag.
        const { data: msgs, error } = await supabase
          .from('chat_messages')
          .select('role, content, created_at')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: true })
          .limit(200);
        if (error || !msgs) { _consentCache = false; return false; }
        // A consent notice is either recorded on the conversation (code-level gate
        // sets consent_notice_at) or an assistant message that links the tenant's
        // privacy notice (non-white-label tenants: the legacy zerohassle.ai/privacy link).
        let lastNoticeAt: string | null = convo?.consent_notice_at || null;
        const noticeUrl = (privacyUrlOf(tenantCtx.cfg) || '').toLowerCase();
        for (const m of msgs) {
          const role = m.role;
          const content = String(m.content || '').toLowerCase();
          const isNotice = role === 'assistant' && (
            (noticeUrl && content.includes(noticeUrl)) ||
            (!isWhiteLabel(tenantCtx.cfg) && content.includes('zerohassle.ai/privacy'))
          );
          if (isNotice && (!lastNoticeAt || m.created_at > lastNoticeAt)) {
            lastNoticeAt = m.created_at;
          }
        }
        if (!lastNoticeAt) { _consentCache = false; return false; }
        const affirmRegex = AFFIRM_REGEX;
        for (const m of msgs) {
          if (m.role !== 'user') continue;
          if (m.created_at <= lastNoticeAt) continue;
          const content = String(m.content || '');
          if (affirmRegex.test(content)) {
            _consentCache = true;
            // Persist sticky flag (fire-and-forget).
            supabase
              .from('chat_conversations')
              .update({ consent_granted_at: new Date().toISOString() })
              .eq('id', conversationId)
              .then(({ error: upErr }) => {
                if (upErr) console.error('[ai-chat] consent persist err:', upErr);
              });
            return true;
          }
        }
        _consentCache = false;
        return false;
      } catch (e) {
        console.error('[ai-chat] consent check failed:', e);
        _consentCache = false;
        return false;
      }
    };

    // Per-tenant consent notice (brand, privacy URL, visitor language). Returning it
    // also records consent_notice_at so the next affirmative reply counts as consent.
    const consentGateReply = (): string => {
      const notice = buildConsentNotice(tenantCtx.cfg, tenantCtx.cfg?.default_language || 'en');
      if (conversationId) {
        supabase.from('chat_conversations').update({ consent_notice_at: new Date().toISOString() })
          .eq('id', conversationId).then(({ error: e }) => { if (e) console.error('[ai-chat] consent notice persist err:', e); });
      }
      return notice;
    };

    // Check if conversation has active support session
    if (conversationId) {
      // PARALLEL: Fetch conversation data AND active session simultaneously
      const [conversationResult, sessionResult] = await Promise.all([
        supabase
          .from('chat_conversations')
          .select('widget_id')
          .eq('id', conversationId)
          .single(),
        supabase
          .from('support_sessions')
          .select('id, status, last_reminder_at, last_agent_message_at, inactivity_offer_sent_at')
          .eq('conversation_id', conversationId)
          .in('status', ['pending', 'active'])
          .maybeSingle()
      ]);

      const conversationData = conversationResult.data;

      // Fetch widget config for support settings (depends on conversationData)
      let inactivityTimeout = 60; // Default 60 seconds
      let agentInactivityHours = 2; // Default 2 hours
      let reminderCooldownMinutes = 5; // Default 5 minutes
      if (conversationData?.widget_id) {
        const { data: widgetConfig } = await supabase
          .from('widget_configurations')
          .select('support_inactivity_timeout, agent_inactivity_hours, reminder_cooldown_minutes')
          .eq('id', conversationData.widget_id)
          .single();
        
        if (widgetConfig?.support_inactivity_timeout) {
          inactivityTimeout = widgetConfig.support_inactivity_timeout;
        }
        if (widgetConfig?.agent_inactivity_hours) {
          agentInactivityHours = widgetConfig.agent_inactivity_hours;
        }
        if (widgetConfig?.reminder_cooldown_minutes) {
          reminderCooldownMinutes = widgetConfig.reminder_cooldown_minutes;
        }
      }

      const activeSession = sessionResult.data;
      if (activeSession) {
        // Check if any human agent has actually sent messages
        const { data: agentMessages } = await supabase
          .from('chat_messages')
          .select('id')
          .eq('conversation_id', conversationId)
          .eq('is_human_agent', true)
          .limit(1);

        // Only silence AI if agent has actually engaged in conversation
        if (agentMessages && agentMessages.length > 0) {
          // Check if the user is asking to resolve/cancel the support session
          const resolvePatterns = [
            /don'?t need (human |the |a )?(support|help|assistance)/i,
            /cancel (the |this )?(support|session|request|chat|conversation)/i,
            /never\s*mind (the )?(agent|support|human)/i,
            /agent (is)?n'?t needed/i,
            /just (talk to|use|want|need) (the )?(bot|ai|chatbot)/i,
            /resolve (the |this )?(session|support|chat|conversation)/i,
            /end (the |this )?(human |support )?(chat|session|conversation)/i,
            /(I'?ll |just |rather |want to |I )(use|talk to|chat with) (the )?(ai|bot|chatbot)/i,
            /no need for (a )?(human|agent|support)/i,
            /stop waiting for (a )?(human|agent|support)/i,
            /forget (about )?(the )?(human|agent|support)/i,
            /go back to (the )?(ai|bot|chatbot)/i,
            /return to (the )?(ai|bot|chatbot)/i,
            /ai (can |will )?(help|assist)/i,
            /don'?t need (any )?(more )?(help|support|assistance)( anymore)?/i,
            /no (more |longer need )?(help|support|human)/i,
            /(without|without the) (support |human |the )?(human|agent|support team)/i,
            /close (the |this )?(support|session|chat|conversation)/i,
            /talk (to|with) (the )?(chatbot|bot|ai) (again|instead)/i,
            // New explicit patterns from user requests
            /^close this session$/i,
            /^cancel this conversation$/i,
            /^close this chat$/i,
            /^resolve it( please)?$/i,
            /close (this )?chat\s*\/?\s*resolve/i,
            /resolve (this )?(please|it|now)/i,
            /^end (this )?session$/i,
            /^end (this )?chat$/i,
            /^stop (this )?(session|chat|conversation)$/i,
            /^finish (this )?(session|chat|conversation)$/i,
            /^done( with)? (this )?(session|chat|conversation|support)?$/i,
            /^that'?s all( thanks)?$/i,
            /^no more (questions|help needed)$/i,
            /^i'?m (good|done|all set)( now)?( thanks)?$/i,
          ];
          
          // Check if user is confirming to switch back to AI after inactivity offer
          const confirmSwitchPatterns = [
            /^(yes|yeah|yep|sure|ok|okay|yup|please|go ahead|switch|do it)$/i,
            /yes,?\s*(please|switch|go ahead)/i,
            /switch (to|back to) (the )?(ai|bot|chatbot)/i,
            /go (back )?to (the )?(ai|bot|chatbot)/i,
            /continue with (the )?(ai|bot|chatbot)/i
          ];
          
          const userWantsToResolve = resolvePatterns.some(pattern => pattern.test(message));
          const userConfirmsSwitchToAi = confirmSwitchPatterns.some(pattern => pattern.test(message));
          
          // Check if we recently offered to switch to AI due to agent inactivity
          const now = new Date();
          const inactivityOfferSentAt = activeSession.inactivity_offer_sent_at 
            ? new Date(activeSession.inactivity_offer_sent_at) 
            : null;
          const offerWasRecentlySent = inactivityOfferSentAt && 
            (now.getTime() - inactivityOfferSentAt.getTime()) < 24 * 60 * 60 * 1000; // Within 24 hours
          
          // If user confirms switch and we recently offered, resolve the session
          if (userConfirmsSwitchToAi && offerWasRecentlySent) {
            console.log('[ai-chat] User confirmed switch to AI after inactivity offer, resolving session');
            
            // Resolve the session
            await supabase
              .from('support_sessions')
              .update({ 
                status: 'resolved', 
                resolved_at: now.toISOString(),
                inactivity_offer_sent_at: null 
              })
              .eq('id', activeSession.id);
            
            // Clear human_requested flag on conversation
            await supabase
              .from('chat_conversations')
              .update({ human_requested: false })
              .eq('id', conversationId);
            
            // Insert a system message
            await supabase
              .from('chat_messages')
              .insert({
                conversation_id: conversationId,
                role: 'system',
                content: '🤖 Support session ended due to agent inactivity. The AI assistant is now helping you again.',
                is_human_agent: false
              });
            
            return new Response(JSON.stringify({ 
              response: "I've ended the support session and I'm back to assist you! How can I help you today?" 
            }), {
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
          }
          
          // IMMEDIATE RESOLUTION: When user explicitly asks to close/cancel/resolve the session
          if (userWantsToResolve) {
            console.log('[ai-chat] User wants to resolve support session, resolving immediately');
            
            // Resolve the session immediately
            await supabase
              .from('support_sessions')
              .update({ 
                status: 'resolved', 
                resolved_at: now.toISOString(),
                inactivity_offer_sent_at: null 
              })
              .eq('id', activeSession.id);
            
            // Clear human_requested flag on conversation
            await supabase
              .from('chat_conversations')
              .update({ human_requested: false })
              .eq('id', conversationId);
            
            // Insert a resolution message
            await supabase
              .from('chat_messages')
              .insert({
                conversation_id: conversationId,
                role: 'assistant',
                content: '✅ The support session has been closed. I\'m back to assist you! Is there anything else I can help you with?',
                is_human_agent: false
              });
            
            return new Response(JSON.stringify({ 
              response: "✅ The support session has been closed. I'm back to assist you! Is there anything else I can help you with?"
            }), {
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            });
          } else {
            // Check for agent inactivity (hours-based)
            const lastAgentMessageAt = activeSession.last_agent_message_at 
              ? new Date(activeSession.last_agent_message_at) 
              : null;
            const agentInactivityMs = agentInactivityHours * 60 * 60 * 1000;
            const isAgentInactive = lastAgentMessageAt && 
              (now.getTime() - lastAgentMessageAt.getTime()) > agentInactivityMs;
            
            // If agent is inactive for X hours and we haven't offered to switch recently
            if (isAgentInactive && !offerWasRecentlySent) {
              console.log('[ai-chat] Agent inactive for', agentInactivityHours, 'hours, offering to switch to AI');
              
              // Update inactivity offer timestamp
              await supabase
                .from('support_sessions')
                .update({ inactivity_offer_sent_at: now.toISOString() })
                .eq('id', activeSession.id);
              
              const hoursInactive = Math.round((now.getTime() - lastAgentMessageAt.getTime()) / (60 * 60 * 1000));
              
              return new Response(JSON.stringify({ 
                response: `It looks like our support agent hasn't responded in ${hoursInactive} hour${hoursInactive > 1 ? 's' : ''}. Would you like me to take over and assist you instead? Just reply "Yes" to switch back to the AI assistant, or wait for the agent to respond.`,
                offer_switch_to_ai: true
              }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
              });
            }
            
            const lastReminder = activeSession.last_reminder_at ? new Date(activeSession.last_reminder_at) : null;
            const timeSinceLastReminder = lastReminder ? (now.getTime() - lastReminder.getTime()) : Infinity;
            
            // Use configurable reminder cooldown (in minutes, convert to ms)
            const reminderCooldownMs = reminderCooldownMinutes * 60 * 1000;
            
            // Check if agent has sent a message in the last 10 minutes
            // If so, suppress the "agent is assisting you" message to avoid interrupting active conversation
            const lastAgentMsgAt = activeSession.last_agent_message_at 
              ? new Date(activeSession.last_agent_message_at) 
              : null;
            const TEN_MINUTES_MS = 10 * 60 * 1000;
            const agentRecentlyActive = lastAgentMsgAt && 
              (now.getTime() - lastAgentMsgAt.getTime()) < TEN_MINUTES_MS;
            
            // If agent is actively engaged (replied within 10 minutes), stay silent
            // to let the human conversation flow naturally
            if (agentRecentlyActive) {
              console.log('[ai-chat] Agent active within 10 minutes, staying silent');
              return new Response(JSON.stringify({ response: '', silent: true }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
              });
            }
            
            // Only send a reminder if more than the configured cooldown has passed
            if (!lastReminder || timeSinceLastReminder > reminderCooldownMs) {
              // Update last reminder timestamp
              await supabase
                .from('support_sessions')
                .update({ last_reminder_at: now.toISOString() })
                .eq('id', activeSession.id);
              
              // Return just the reminder message, no AI answer
              return new Response(JSON.stringify({ 
                response: "A support agent is currently assisting you. They will respond to your message as soon as possible. If you'd like to cancel the support request and return to the AI assistant, just let me know!" 
              }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
              });
            } else {
              // Less than configured timeout since last reminder - AI stays completely silent
              return new Response(JSON.stringify({ response: '', silent: true }), {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
              });
            }
          }
        }
        // If session is active but agent hasn't sent messages yet, let AI continue responding
      }
    }

    // === PARALLELIZED INITIALIZATION ===
    // Fire all independent DB lookups simultaneously for maximum speed
    
    // Token budget constants - prevents context overflow
    // MAX_CSV_CHARS raised to 40k to allow full artist catalogues (57 AC/DC × ~600 chars = 34k)
    const MAX_CSV_CHARS = 40000;
    const MAX_DOC_CHARS = 12000;
    const MAX_TOTAL_KNOWLEDGE = 52000;
    
    // Detect simple queries early — preliminary check (refined after allMessages is available)
    const isGreeting = message.match(/^(hi|hello|hey|thanks|thank you|ok|okay|bye|goodbye|good morning|good afternoon|good evening|what time|how are you)/i);
    const isShortMessage = message.length < 50 && message.split(' ').length <= 5;
    
    // Preliminary: assume simple if it looks like a greeting. Will be refined after allMessages loads.
    let isSimpleQuery = !!(isGreeting && isShortMessage);
    
    // Build parallel fetch promises
    const parallelFetches: Record<string, PromiseLike<Dynamic>> = {};
    
    // 1. Widget config resolution
    if (conversationId) {
      parallelFetches.convWidgetId = supabase
        .from('chat_conversations')
        .select('widget_id')
        .eq('id', conversationId)
        .single();
    }
    if (providedWidgetId) {
      parallelFetches.widgetById = supabase
        .from('widget_configurations')
        .select('*')
        .eq('id', providedWidgetId)
        .eq('enabled', true)
        .single();
    }
    if (domain) {
      const normalized = domain.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
      parallelFetches.widgetByDomain = supabase
        .from('widget_configurations')
        .select('*')
        .in('domain', [normalized, `www.${normalized}`, domain])
        .eq('enabled', true)
        .maybeSingle();
    }
    
    // 2. Global AI model config (always needed)
    parallelFetches.aiModelConfig = supabase
      .from('global_settings')
      .select('value')
      .eq('key', 'ai_model_config')
      .single();
    
    // 3. Conversation history (serves double duty: context-aware RAG + LLM messages)
    if (conversationId) {
      parallelFetches.allMessages = supabase
        .from('chat_messages')
        .select('role, content, is_human_agent')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });
      
      // 4. Resolved session check for reopen detection
      parallelFetches.resolvedSession = supabase
        .from('support_sessions')
        .select('id, status, resolved_at')
        .eq('conversation_id', conversationId)
        .eq('status', 'resolved')
        .maybeSingle();
    }
    
    // Execute ALL parallel fetches at once
    const fetchKeys = Object.keys(parallelFetches);
    const fetchResults = await Promise.all(Object.values(parallelFetches));
    const fetched: Record<string, Dynamic> = {};
    fetchKeys.forEach((key, i) => { fetched[key] = fetchResults[i]; });
    perfMark('initial parallel fetches done');
    
    // --- Resolve widget config from parallel results ---
    let widgetConfig: Dynamic = null;
    
    // Priority 1: conversation's widget_id
    if (fetched.convWidgetId?.data?.widget_id) {
      // Need to fetch the actual config - check if providedWidgetId matches to reuse
      if (providedWidgetId === fetched.convWidgetId.data.widget_id && fetched.widgetById?.data) {
        widgetConfig = fetched.widgetById.data;
      } else {
        const { data: widgetById } = await supabase
          .from('widget_configurations')
          .select('*')
          .eq('id', fetched.convWidgetId.data.widget_id)
          .eq('enabled', true)
          .single();
        if (widgetById) widgetConfig = widgetById;
      }
      if (widgetConfig) console.log('[ai-chat] Resolved widget via conversation widget_id:', widgetConfig.id);
    }
    
    // Priority 2: explicit widgetId
    if (!widgetConfig && fetched.widgetById?.data) {
      widgetConfig = fetched.widgetById.data;
      console.log('[ai-chat] Resolved widget via provided widgetId:', widgetConfig.id);
    }
    
    // Priority 3: domain-based
    if (!widgetConfig && fetched.widgetByDomain?.data) {
      widgetConfig = fetched.widgetByDomain.data;
    } else if (!widgetConfig && domain) {
      const { data: defaultConfig } = await supabase
        .from('widget_configurations')
        .select('*')
        .eq('domain', 'default')
        .eq('enabled', true)
        .maybeSingle();
      widgetConfig = defaultConfig;
    }

    console.log('Widget config:', widgetConfig?.id);
    tenantCtx.cfg = widgetConfig;
    const whiteLabel = isWhiteLabel(widgetConfig);
    const brandName = brandNameOf(widgetConfig);
    const supportStatus = computeSupportStatus(widgetConfig, new Date());
    const handoffEnabled = widgetConfig?.human_handoff_enabled !== false;
    const agentsOnline = supportStatus.agentsOnline;
    const schedulingAvailable = schedulingAvailableFor(widgetConfig);
    const defaultCalendarUrl: string | null = widgetConfig?.appointment_calendar_link || (whiteLabel ? null : LEGACY_DEFAULT_CALENDAR);

    // --- Build context-aware query from already-fetched messages ---
    let contextAwareQuery = message;
    const allMessages = fetched.allMessages?.data || [];
    
    if (allMessages.length > 0) {
      // Extract recent user messages (allMessages is ascending, take last 3 user msgs)
      const recentUserMessages = allMessages
        .filter((m: ChatHistoryMessage) => m.role === 'user')
        .slice(-3)
        .map((m: ChatHistoryMessage) => m.content);
      
      if (recentUserMessages.length > 0) {
        const contextTerms = recentUserMessages.join(' ');
        contextAwareQuery = `${message} ${contextTerms}`.substring(0, 500);
        console.log(`[ai-chat] Context-aware query from ${recentUserMessages.length} recent user messages`);
      }
    }
    
    // Refine isSimpleQuery now that allMessages is available
    // Short follow-ups like "yes please" in product conversations MUST trigger RAG
    if (isSimpleQuery && allMessages.length > 0) {
      const hasProductContext = allMessages.some((m: ChatHistoryMessage) => 
        m.role === 'assistant' && (
          m.content?.includes('https://') || 
          (m.content?.includes('[') && m.content?.includes(']('))
        )
      );
      if (hasProductContext) {
        isSimpleQuery = false;
        console.log('[ai-chat] Overriding isSimpleQuery=false due to prior product context');
      }
    }
    
    if (widgetConfig && !isSimpleQuery) {
      // Skip RAG entirely for simple greetings — saves ~500ms embedding + search time
      
      // Extract search terms early — used by both vector and keyword paths
      // NOTE: stopWords deliberately excludes short music-relevant tokens.
      // "ac" and "dc" are only 2 chars but critical for "AC/DC" — handled via phrase search below.
      const stopWords = new Set(['the', 'any', 'have', 'you', 'can', 'what', 'are', 'there', 'some', 'show', 'find', 'looking', 'for', 'want', 'need', 'does', 'your', 'with', 'this', 'that', 'from', 'more', 'also', 'other', 'else', 'another', 'like', 'about', 'product', 'products', 'stock', 'available', 'sell', 'got', 'list', 'all', 'merch', 'merchandise', 'clothing', 'clothes', 'items', 'item', 'stuff', 'me', 'my', 'do', 'please', 'tell', 'give', 'get', 'see', 'which', 'where', 'how', 'much', 'many', 'would', 'could', 'should', 'know', 'something', 'anything', 'everything', 'browse', 'check', 'display', 'offer', 'offers', 'buy', 'purchase', 'order', 'price', 'prices', 'cost', 'cheap', 'expensive', 'best', 'good', 'great', 'nice', 'cool', 'new', 'old', 'big', 'small']);
      
      const extractTerms = (text: string) => text
        .toLowerCase()
        .replace(/[^a-z0-9/\s\u00e0-\u00ff\u00f6\u00fc\u00e4\u00eb\u00ef\u00f4\u00e9\u00e8]/g, ' ')
        .split(/\s+/)
        .filter((w: string) => w.length >= 2 && !stopWords.has(w))
        .filter((w: string, i: number, arr: string[]) => arr.indexOf(w) === i);

      // ── PHRASE EXTRACTION ──────────────────────────────────────────────────────
      // Extract meaningful multi-word phrases from the current message (e.g. "frank zappa", "ac/dc")
      // These are searched as a SINGLE ilike phrase which is far more precise than individual word ORs.
      const extractPhrases = (text: string): string[] => {
        const phrases: string[] = [];
        const lower = text.toLowerCase();
        
        // Match known band/artist name patterns (2-4 consecutive non-stop-word tokens)
        // Strategy: extract 2-gram and 3-gram sequences, filter out stop-word-only n-grams
        const tokens = lower
          .replace(/[^a-z0-9/\s\u00e0-\u00ff]/g, ' ')
          .split(/\s+/)
          .filter(w => w.length >= 1);
        
        // 2-grams (e.g. "frank zappa", "ac dc", "black sabbath")
        for (let i = 0; i < tokens.length - 1; i++) {
          const t1 = tokens[i], t2 = tokens[i + 1];
          if (!stopWords.has(t1) && !stopWords.has(t2) && (t1.length >= 2 || t2.length >= 2)) {
            phrases.push(`${t1} ${t2}`);
          }
        }
        // 3-grams (e.g. "iron maiden shirts")
        for (let i = 0; i < tokens.length - 2; i++) {
          const t1 = tokens[i], t2 = tokens[i + 1], t3 = tokens[i + 2];
          if (!stopWords.has(t1) && !stopWords.has(t3)) {
            phrases.push(`${t1} ${t2} ${t3}`);
          }
        }
        // Also treat slash-delimited tokens as a phrase (e.g. "ac/dc")
        const slashMatches = lower.match(/[a-z]{1,5}\/[a-z]{1,5}/g) || [];
        phrases.push(...slashMatches);
        
        return [...new Set(phrases)];
      };

      // Terms from current message only — these are highest priority (e.g. "Frank Zappa")
      const currentMessageTerms = extractTerms(message);
      const currentMessagePhrases = extractPhrases(message);

      // ── REFERENTIAL FOLLOW-UP DETECTION ───────────────────────────────────────
      // When user says "which of those have the singer on them?" — the current message
      // has NO entity (no band name). We must inherit the subject from prior context.
      // Detect pronoun-heavy / referential messages and promote context terms to PRIMARY.
      const REFERENTIAL_PATTERNS = /\b(those|these|them|they|it|that one|do any|which of|of those|of them|from those|in that list|among those|the ones|any of them)\b/i;
      const isReferentialFollowUp = REFERENTIAL_PATTERNS.test(message) && currentMessageTerms.length <= 3;

      if (isReferentialFollowUp && allMessages.length > 0) {
        // Extract the most recent ASSISTANT message — it contains the products just shown.
        // Pull entity terms from the last assistant message + last user message that had entities.
        const recentAssistantMsg = [...allMessages].reverse().find((m) => m.role === 'assistant')?.content || '';
        const lastUserWithEntities = [...allMessages]
          .filter((m) => m.role === 'user' && extractTerms(m.content).length > 2)
          .slice(-1)[0]?.content || '';

        const inheritedTerms = extractTerms(`${lastUserWithEntities} ${recentAssistantMsg.substring(0, 400)}`);
        const inheritedPhrases = extractPhrases(`${lastUserWithEntities}`);

        // Merge inherited terms into currentMessage* arrays so they go through PRIMARY keyword search
        const existingTermSet = new Set(currentMessageTerms);
        const existingPhraseSet = new Set(currentMessagePhrases);
        for (const t of inheritedTerms) {
          if (!existingTermSet.has(t)) { currentMessageTerms.push(t); existingTermSet.add(t); }
        }
        for (const p of inheritedPhrases) {
          if (!existingPhraseSet.has(p)) { currentMessagePhrases.push(p); existingPhraseSet.add(p); }
        }
        console.log(`[ai-chat] Referential follow-up detected — inherited ${inheritedTerms.length} terms + ${inheritedPhrases.length} phrases from prior context`);
      }

      // Terms from full context-aware query (includes prior conversation context)
      const searchTerms = extractTerms(contextAwareQuery)
        .filter((w: string) => !currentMessageTerms.includes(w)); // Avoid duplicates
      
      console.log(`[ai-chat] Search terms: [${currentMessageTerms.join(', ')}], phrases: [${currentMessagePhrases.join(', ')}]`);

      // ── TYPO-TOLERANCE PREPROCESSOR ───────────────────────────────────────────
      // For each meaningful query token (>=4 chars), ask the DB for the closest
      // catalog token via trigram similarity. If a correction is found, we expand
      // (NOT replace) the phrase/term sets so the phrase ILIKE branch can hit the
      // intended row. Failures here are non-fatal — we just keep the originals.
      try {
        const correctionTokens = currentMessageTerms.filter((t: string) => t.length >= 4);
        if (correctionTokens.length > 0 && correctionTokens.length <= 8) {
          const corrections = await Promise.all(
            correctionTokens.map(async (tok: string) => {
              try {
                const { data, error } = await supabase.rpc('suggest_csv_token_correction', {
                  p_widget_id: widgetConfig.id,
                  p_token: tok,
                });
                if (error || !data || typeof data !== 'string' || data.length === 0) return null;
                if (data.toLowerCase() === tok.toLowerCase()) return null;
                return { from: tok, to: data };
              } catch { return null; }
            })
          );
          const applied = corrections.filter((c): c is { from: string; to: string } => c !== null);
          if (applied.length > 0) {
            console.log(`[ai-chat] Query typo correction: ${applied.map(c => `${c.from} → ${c.to}`).join(', ')}`);
            // Build a corrected message string and re-extract phrases/terms from it.
            let corrected = message.toLowerCase();
            for (const c of applied) {
              corrected = corrected.replace(new RegExp(`\\b${c.from}\\b`, 'gi'), c.to);
            }
            const newTerms = extractTerms(corrected);
            const newPhrases = extractPhrases(corrected);
            const termSet = new Set(currentMessageTerms);
            const phraseSet = new Set(currentMessagePhrases);
            for (const t of newTerms) if (!termSet.has(t)) { currentMessageTerms.push(t); termSet.add(t); }
            for (const p of newPhrases) if (!phraseSet.has(p)) { currentMessagePhrases.push(p); phraseSet.add(p); }
            console.log(`[ai-chat] Expanded after correction → terms: [${currentMessageTerms.join(', ')}], phrases: [${currentMessagePhrases.join(', ')}]`);
          }
        }
      } catch (e) {
        console.warn('[ai-chat] Typo preprocessor failed (non-fatal):', e);
      }
      
      // Determine if we can do embeddings
      const hasCustomKey = !!(widgetConfig.custom_ai_api_key);
      
      // STRATEGY: Run embedding (if possible) and keyword search IN PARALLEL
      // This way keyword results are ready instantly even if embedding takes time
      const searchPromises: Record<string, PromiseLike<Dynamic>> = {};
      
      // Vector search — now available for all widgets via Gemini text-embedding-004
      // (custom key uses OpenAI text-embedding-3-small; default uses Gemini via LOVABLE_API_KEY)
      // Wrap in a 2-second timeout — embeddings normally return in <500ms; if it hangs we'd
      // rather degrade to keyword-only than block the whole response.
      {
        const embeddingStart = Date.now();
        const embeddingPromise = generateEmbedding(
          contextAwareQuery,
          widgetConfig.custom_ai_api_key,
          widgetConfig.custom_ai_provider || 'openai'
        ).then((r) => { console.log(`[ai-chat][perf] embedding took ${Date.now() - embeddingStart}ms`); return r; });
        const timeoutPromise = new Promise<null>(resolve => setTimeout(() => {
          console.log('[ai-chat][perf] embedding timed out after 2000ms — falling back to keyword-only');
          resolve(null);
        }, 2000));
        searchPromises.embedding = Promise.race([embeddingPromise, timeoutPromise]);
      }

      // PRIMARY keyword search — SPLIT into phrase search (high priority) and word search (fallback).
      // Phrase matches (e.g. "led zeppelin") are far more precise than individual word matches
      // ("led" alone matches thousands of irrelevant rows). By separating them we can assign
      // different similarity scores and prevent noise from crowding out real results.
      {
        // PHRASE search — highest priority (e.g. "led zeppelin", "ac/dc", "iron maiden")
        if (currentMessagePhrases.length > 0) {
          const phraseCsvConditions = currentMessagePhrases.map((p: string) => `content_text.ilike.%${p}%`);
          searchPromises.csvKeywordPhrase = supabase
            .from('csv_knowledge_data')
            .select('id, file_name, content_text, row_data')
            .eq('widget_id', widgetConfig.id)
            .or(phraseCsvConditions.join(','))
            .limit(150);

          const phraseDocConditions = currentMessagePhrases.map((p: string) => `content.ilike.%${p}%,file_name.ilike.%${p}%`);
          searchPromises.docKeywordPhrase = supabase
            .from('knowledge_documents')
            .select('id, file_name, content, source_type, source_url')
            .eq('widget_id', widgetConfig.id)
            .or(phraseDocConditions.join(','))
            .limit(15);
        }

        // WORD search — lower priority fallback for single-word artists (e.g. "Metallica")
        if (currentMessageTerms.length > 0) {
          const wordCsvConditions = currentMessageTerms.map((t: string) => `content_text.ilike.%${t}%`);
          searchPromises.csvKeywordWord = supabase
            .from('csv_knowledge_data')
            .select('id, file_name, content_text, row_data')
            .eq('widget_id', widgetConfig.id)
            .or(wordCsvConditions.join(','))
            .limit(80);

          const wordDocConditions = currentMessageTerms.map((t: string) => `content.ilike.%${t}%,file_name.ilike.%${t}%`);
          searchPromises.docKeywordWord = supabase
            .from('knowledge_documents')
            .select('id, file_name, content, source_type, source_url')
            .eq('widget_id', widgetConfig.id)
            .or(wordDocConditions.join(','))
            .limit(10);
        }
      }

      // TERTIARY: Trigram FTS search — third retrieval path for fuzzy/slash-token matches.
      // Handles: AC/DC, "Frank Zappa", mixed-case artist names, partial word matches.
      // Uses the search_csv_knowledge_fts RPC backed by the pg_trgm GIN index.
      {
        // Build a focused query from the most specific terms (avoid stop-words in the FTS query)
        const ftsQuery = [...currentMessagePhrases, ...currentMessageTerms].slice(0, 5).join(' ');
        if (ftsQuery.length >= 3) {
          searchPromises.csvFts = supabase.rpc('search_csv_knowledge_fts', {
            p_widget_id: widgetConfig.id,
            p_query: ftsQuery,
            p_limit: 60,
          });
          // Mirror FTS over knowledge_documents — catches brand names ("Trovier"),
          // single-token industry queries ("real estate"), and slug/url fragments
          // when vector similarity is too weak.
          searchPromises.docFts = supabase.rpc('search_knowledge_documents_fts', {
            p_widget_id: widgetConfig.id,
            p_query: ftsQuery,
            p_limit: 30,
          });
        }
      }

      // SECONDARY keyword search — context terms from prior conversation (supplementary)
      if (searchTerms.length > 0) {
        const csvLikeConditions = searchTerms.map((term: string) => `content_text.ilike.%${term}%`).join(',');
        searchPromises.csvKeyword = supabase
          .from('csv_knowledge_data')
          .select('id, file_name, content_text, row_data')
          .eq('widget_id', widgetConfig.id)
          .or(csvLikeConditions)
          .limit(25);
        
        // Document keyword search — also search knowledge_documents by content + file_name
        const docLikeConditions = searchTerms.map((term: string) => `content.ilike.%${term}%,file_name.ilike.%${term}%`).join(',');
        searchPromises.docKeyword = supabase
          .from('knowledge_documents')
          .select('id, file_name, content, source_type, source_url')
          .eq('widget_id', widgetConfig.id)
          .or(docLikeConditions)
          .limit(10);
      }
      
      // Execute all searches in parallel
      const searchKeys = Object.keys(searchPromises);
      const searchResults = await Promise.all(Object.values(searchPromises));
      const searched: Record<string, Dynamic> = {};
      searchKeys.forEach((key, i) => { searched[key] = searchResults[i]; });
      perfMark('keyword + embedding searches done');
      
      let relevantCsvRows: CsvKnowledgeRow[] = [];
      let relevantDocs: KnowledgeDoc[] = [];
      
      // Process vector search results if embedding succeeded
      const queryEmbedding = searched.embedding || null;
      if (queryEmbedding) {
        console.log(`[ai-chat] Generated query embedding, performing vector searches...`);
        
        const [csvRagResult, docRagResult, chunkRagResult] = await Promise.all([
          supabase.rpc('match_csv_knowledge', {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetConfig.id,
            match_threshold: 0.25,
            match_count: 25
          }),
          supabase.rpc('match_knowledge_documents', {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetConfig.id,
            match_threshold: 0.25,
            match_count: 10
          }),
          // Chunk-level RAG — critical for long documents (e.g. Google Drive KBs)
          // where the full doc embedding is too coarse to surface the right section.
          supabase.rpc('match_document_chunks', {
            query_embedding: JSON.stringify(queryEmbedding),
            match_widget_id: widgetConfig.id,
            match_threshold: 0.25,
            match_count: 12
          })
        ]);
        
        if (!csvRagResult.error && csvRagResult.data) {
          relevantCsvRows = csvRagResult.data;
        }
        if (!docRagResult.error && docRagResult.data) {
          relevantDocs = docRagResult.data;
        }
        // Merge chunk matches as additional pseudo-documents so the downstream
        // builder treats them like any other knowledge snippet. Chunk rows already
        // expose file_name, source_type, source_url, and similarity.
        if (!chunkRagResult.error && Array.isArray(chunkRagResult.data) && chunkRagResult.data.length > 0) {
          const chunkDocs = chunkRagResult.data.map((c) => ({
            id: `chunk:${c.id}`,
            file_name: `${c.file_name}${typeof c.chunk_index === 'number' ? ` §${c.chunk_index}` : ''}`,
            content: c.content,
            source_type: c.source_type,
            source_url: c.source_url,
            similarity: c.similarity,
          }));
          console.log(`[ai-chat] Document chunk RAG: ${chunkDocs.length} chunk matches merged`);
          relevantDocs = [...relevantDocs, ...chunkDocs].sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
        }

      } else {
        console.log(`[ai-chat] No embedding available — using keyword-only search path`);
      }
      
      // Merge PHRASE keyword CSV results — HIGHEST priority (e.g. "led zeppelin" matches only Led Zeppelin products)
      // CRITICAL: phrase matches are AUTHORITATIVE. Override similarity on rows already present
      // in relevantCsvRows (from vector search) so a coincidentally-high vector match
      // (e.g. a generic shirt scoring 0.98 on "Led Zeppelin merch") cannot outrank an exact
      // phrase match. Without this override, the existingIds filter previously left
      // phrase-matched rows stuck at their lower vector similarity.
      const phraseMatchedIds = new Set<string>();
      if (searched.csvKeywordPhrase && !searched.csvKeywordPhrase.error && searched.csvKeywordPhrase.data?.length > 0) {
        const phraseRows = searched.csvKeywordPhrase.data;
        console.log(`[ai-chat] CSV phrase keyword search: ${phraseRows.length} matches (phrases: [${currentMessagePhrases.join(', ')}])`);

        const phraseRowById = new Map<string, CsvKnowledgeRow>();
        for (const r of phraseRows) {
          phraseRowById.set(r.id, r);
          phraseMatchedIds.add(r.id);
        }

        // Bump similarity on existing rows that are also phrase matches
        relevantCsvRows = relevantCsvRows.map((r) =>
          phraseRowById.has(r.id) ? { ...r, similarity: 0.99 } : r
        );
        const existingIds = new Set(relevantCsvRows.map((r) => r.id));
        const newRows = phraseRows
          .filter((r: CsvKnowledgeRow) => !existingIds.has(r.id))
          .map((r: CsvKnowledgeRow) => ({ ...r, similarity: 0.99 }));

        relevantCsvRows = [...newRows, ...relevantCsvRows];
      }

      // Merge WORD keyword CSV results — lower priority (individual terms like "led" may match broadly)
      if (searched.csvKeywordWord && !searched.csvKeywordWord.error && searched.csvKeywordWord.data?.length > 0) {
        const wordRows = searched.csvKeywordWord.data;
        console.log(`[ai-chat] CSV word keyword search: ${wordRows.length} matches (terms: [${currentMessageTerms.join(', ')}])`);

        const existingIds = new Set(relevantCsvRows.map((r) => r.id));
        const newRows = wordRows
          .filter((r: CsvKnowledgeRow) => !existingIds.has(r.id))
          // If phrase matches exist, word-only matches are noise — demote hard so they
          // don't crowd authoritative phrase rows out of the CSV character budget.
          .map((r: CsvKnowledgeRow) => ({ ...r, similarity: phraseMatchedIds.size > 0 ? 0.55 : 0.88 }));

        relevantCsvRows = [...relevantCsvRows, ...newRows]; // Append AFTER phrase matches
      }

      // Merge PHRASE doc keyword results — AUTHORITATIVE, override existing similarity too
      if (searched.docKeywordPhrase && !searched.docKeywordPhrase.error && searched.docKeywordPhrase.data?.length > 0) {
        const phraseDocs = searched.docKeywordPhrase.data;
        const phraseDocById = new Map<string, KnowledgeDoc>();
        for (const d of phraseDocs) phraseDocById.set(d.id, d);
        relevantDocs = relevantDocs.map((d) =>
          phraseDocById.has(d.id) ? { ...d, similarity: 0.97 } : d
        );
        const existingDocIds = new Set(relevantDocs.map((d) => d.id));
        const newDocs = phraseDocs
          .filter((d: KnowledgeDoc) => !existingDocIds.has(d.id))
          .map((d: KnowledgeDoc) => ({ ...d, similarity: 0.97 }));
        relevantDocs = [...newDocs, ...relevantDocs];
      }

      // Merge WORD doc keyword results
      if (searched.docKeywordWord && !searched.docKeywordWord.error && searched.docKeywordWord.data?.length > 0) {
        const wordDocs = searched.docKeywordWord.data;
        const existingDocIds = new Set(relevantDocs.map((d) => d.id));
        const newDocs = wordDocs
          .filter((d: KnowledgeDoc) => !existingDocIds.has(d.id))
          .map((d: KnowledgeDoc) => ({ ...d, similarity: 0.85 }));
        relevantDocs = [...relevantDocs, ...newDocs];
      }

      // Merge SECONDARY keyword CSV results (context terms from prior messages)
      if (searched.csvKeyword && !searched.csvKeyword.error && searched.csvKeyword.data?.length > 0) {
        const textRows = searched.csvKeyword.data;
        console.log(`[ai-chat] CSV context keyword search: ${textRows.length} matches for context terms: ${searchTerms.join(', ')}`);
        
        const existingIds = new Set(relevantCsvRows.map((r) => r.id));
        const newRows = textRows
          .filter((r: CsvKnowledgeRow) => !existingIds.has(r.id))
          .map((r: CsvKnowledgeRow) => ({ ...r, similarity: 0.85 })); // Lower priority than primary
        
        // Append after primary results to preserve priority ordering
        relevantCsvRows = [...relevantCsvRows, ...newRows];
      }
      
      // Merge SECONDARY keyword document results (context terms)
      if (searched.docKeyword && !searched.docKeyword.error && searched.docKeyword.data?.length > 0) {
        const docTextRows = searched.docKeyword.data;
        console.log(`[ai-chat] Doc context keyword search: ${docTextRows.length} matches`);
        
        const existingDocIds = new Set(relevantDocs.map((d) => d.id));
        const newDocs = docTextRows
          .filter((d: KnowledgeDoc) => !existingDocIds.has(d.id))
          .map((d: KnowledgeDoc) => ({ ...d, similarity: 0.82 }));
        
        relevantDocs = [...relevantDocs, ...newDocs];
      }

      // Merge TERTIARY: trigram FTS results (handles AC/DC, fuzzy artist names, typos).
      // When the phrase ILIKE branch returned ZERO matches (typo case), the trigram FTS
      // path becomes authoritative — pin its top rows so they outrank generic word noise.
      if (searched.csvFts && !searched.csvFts.error && searched.csvFts.data?.length > 0) {
        const ftsRows = searched.csvFts.data;
        const phraseEmpty = phraseMatchedIds.size === 0;
        console.log(`[ai-chat] CSV FTS search: ${ftsRows.length} trigram matches (phraseEmpty=${phraseEmpty})`);
        const existingIds = new Set(relevantCsvRows.map((r) => r.id));
        if (phraseEmpty) {
          // Promote strong fuzzy hits to phrase-tier and prepend
          const pinned = ftsRows
            .filter((r: CsvKnowledgeRow) => (r.similarity || 0) >= 0.4)
            .map((r: CsvKnowledgeRow) => ({ ...r, similarity: 0.95 }));
          const pinnedIds = new Set(pinned.map((r: CsvKnowledgeRow) => r.id));
          // Demote existing word-only rows so the fuzzy hits dominate the budget
          relevantCsvRows = relevantCsvRows.map((r) =>
            pinnedIds.has(r.id) ? { ...r, similarity: 0.95 } : { ...r, similarity: Math.min(r.similarity || 0.5, 0.55) }
          );
          const newPinned = pinned.filter((r: CsvKnowledgeRow) => !existingIds.has(r.id));
          relevantCsvRows = [...newPinned, ...relevantCsvRows];
          // Append remaining FTS rows at normal tertiary priority
          const tail = ftsRows
            .filter((r: CsvKnowledgeRow) => !existingIds.has(r.id) && !pinnedIds.has(r.id))
            .map((r: CsvKnowledgeRow) => ({ ...r, similarity: Math.max(0.8, r.similarity || 0.8) }));
          relevantCsvRows = [...relevantCsvRows, ...tail];
        } else {
          const newFtsRows = ftsRows
            .filter((r: CsvKnowledgeRow) => !existingIds.has(r.id))
            .map((r: CsvKnowledgeRow) => ({ ...r, similarity: Math.max(0.8, r.similarity || 0.8) }));
          relevantCsvRows = [...relevantCsvRows, ...newFtsRows];
        }
      }

      // Merge TERTIARY: trigram FTS results over knowledge_documents.
      // Mirrors the CSV FTS path so brand-name and industry-term queries
      // ("Trovier", "real estate") surface case studies even when vector
      // similarity is weak.
      if (searched.docFts && !searched.docFts.error && searched.docFts.data?.length > 0) {
        const ftsDocs = searched.docFts.data;
        console.log(`[ai-chat] Doc FTS search: ${ftsDocs.length} trigram matches; top=${ftsDocs[0]?.file_name?.slice(0, 60)} (${(ftsDocs[0]?.similarity || 0).toFixed(3)})`);
        // FTS function already ranks by combined title+content similarity. Scale its
        // top scores into the 0.96-0.995 band so the #1 hit (e.g. exact brand-name match
        // like "Trovier") OUTRANKS generic phrase-keyword pins (0.97) — those flood
        // when the user mentions common bigrams like "case study". Use the FTS top
        // score as the reference so relative order is preserved across queries.
        const topFtsSim = Math.max(0.001, ftsDocs[0]?.similarity || 0);
        const pinFor = (sim: number | null | undefined) => {
          const norm = Math.max(0, Math.min(1, (sim || 0) / topFtsSim));
          return 0.96 + norm * 0.035; // 0.96 .. 0.995
        };

        // Bump similarity on existing rows that ALSO hit FTS (e.g. Trovier may be in
        // vector results too) — without this it stays stuck at its lower vector score.
        const ftsById = new Map<string, KnowledgeDoc>(ftsDocs.map((d: KnowledgeDoc) => [d.id, d]));
        relevantDocs = relevantDocs.map((d) => {
          const ftsHit = ftsById.get(d.id);
          if (!ftsHit || (ftsHit.similarity || 0) < 0.4) return d;
          return { ...d, similarity: Math.max(d.similarity || 0, pinFor(ftsHit.similarity)) };
        });
        const existingDocIds = new Set(relevantDocs.map((d) => d.id));
        const pinned = ftsDocs
          .filter((d: KnowledgeDoc) => (d.similarity || 0) >= 0.4 && !existingDocIds.has(d.id))
          .map((d: KnowledgeDoc) => ({ ...d, similarity: pinFor(d.similarity) }));
        const pinnedIds = new Set(pinned.map((d: KnowledgeDoc) => d.id));
        const tail = ftsDocs
          .filter((d: KnowledgeDoc) => !existingDocIds.has(d.id) && !pinnedIds.has(d.id))
          .map((d: KnowledgeDoc) => ({ ...d, similarity: Math.max(0.8, d.similarity || 0.8) }));
        relevantDocs = [...pinned, ...relevantDocs, ...tail];
      }

      // CASE-STUDY BOOST: when the user is asking about portfolio / examples /
      // industries / projects / case studies, give case-study documents an extra
      // similarity bump so they consistently rank above generic blog/marketing
      // pages within the doc budget.
      {
        const CASE_STUDY_INTENT = /\b(case\s*stud(?:y|ies)|portfolio|project|projects|example|examples|work|industr(?:y|ies)|client|clients|reference|references|built|build|made|developed)\b/i;
        const isCaseStudyIntent = CASE_STUDY_INTENT.test(message);
        const isCaseStudyDoc = (d: KnowledgeDoc) =>
          (d.source_url && /\/case-stud/i.test(d.source_url)) ||
          (d.file_name && /case\s*study/i.test(d.file_name));
        if (isCaseStudyIntent) {
          // Multiplicative bump preserves the relative ordering of case-study docs
          // (so an FTS-pinned brand-name hit like "Trovier" still beats other
          // case-study rows that came in via vector match), while still pushing
          // case studies above generic blog/marketing pages.
          relevantDocs = relevantDocs.map((d) => {
            if (!isCaseStudyDoc(d)) return d;
            const cur = typeof d.similarity === 'number' ? d.similarity : 0.7;
            // boostedSimilarity is used only for sort/budget — do NOT collapse to 0.99.
            return { ...d, similarity: cur, boostedSimilarity: cur * 1.1 };
          });
        }
        relevantDocs.sort((a, b) => {
          const sa = (a.boostedSimilarity ?? a.similarity ?? 0) + (isCaseStudyDoc(a) ? 0.02 : 0);
          const sb = (b.boostedSimilarity ?? b.similarity ?? 0) + (isCaseStudyDoc(b) ? 0.02 : 0);
          return sb - sa;
        });
      }

      // === HALLUCINATION MONITORING: record RAG result counts + max similarity ===
      ragCsvCount = relevantCsvRows.length;
      ragDocCount = relevantDocs.length;
      const allSimilarities = [
        ...relevantCsvRows.map((r) => typeof r.similarity === 'number' ? r.similarity : null),
        ...relevantDocs.map((d) => typeof d.similarity === 'number' ? d.similarity : null),
      ].filter((s): s is number => s !== null);
      maxSimilarity = allSimilarities.length > 0 ? Math.max(...allSimilarities) : null;

      // Log zero-RAG events immediately (fire-and-forget)
      if (ragCsvCount === 0 && ragDocCount === 0 && !isSimpleQuery && widgetConfig) {
        logHallucinationEvent(supabase, widgetConfig.id, conversationId || null, 'zero_rag', {
          ragResultsCount: 0,
          maxSimilarityScore: null,
          querySnippet: message,
          model: null, // model var not yet resolved at this point
        });
      } else if (maxSimilarity !== null && maxSimilarity < 0.4 && !isSimpleQuery && widgetConfig) {
        // Low confidence: results found but all below threshold
        logHallucinationEvent(supabase, widgetConfig.id, conversationId || null, 'low_confidence', {
          ragResultsCount: ragCsvCount + ragDocCount,
          maxSimilarityScore: maxSimilarity,
          querySnippet: message,
          model: null, // model var not yet resolved at this point
        });
      }
      
      // Fields that reference OTHER products (cross-sell lists, related items).
      // Including them in the AI context causes hallucinations: the AI sees a sweater name
      // inside a shirt row and presents it as a separate product with an invented URL.
      const CROSS_PRODUCT_FIELDS_TO_STRIP = ['size_color_combinations', 'related_products', 'upsell_products', 'cross_sell_products', 'category_full_urls', 'category_url_keys', 'category_names', 'visibility', 'status', 'sku', 'url_key', 'product_type', 'id', 'available_sizes'];

      // For product images field, keep only the first image URL to save context space
      function trimProductImages(content: string): string {
        return content.replace(/product images:\s*(https?:\/\/[^\s|]+)\|[^\s.]*/gi, 'product images: $1');
      }

      // Strip cross-product pollution fields from a content_text string.
      // Format: "key: value | key: value | ..." — we remove any segment whose key is in the strip list.
      function stripCrossProductFields(content: string): string {
        if (!content) return content;
        // Content may use ". " or " | " as separators between key: value pairs.
        // Detect which separator is used and split accordingly.
        const pipeCount = (content.match(/ \| /g) || []).length;
        const dotCount = (content.match(/\. (?=[a-z])/gi) || []).length;
        const separator = pipeCount >= dotCount ? ' | ' : '. ';
        const segments = content.split(separator);
        const filtered = segments.filter(segment => {
          const colonIdx = segment.indexOf(':');
          if (colonIdx === -1) return true;
          const key = segment.substring(0, colonIdx).trim().toLowerCase().replace(/\s+/g, '_');
          return !CROSS_PRODUCT_FIELDS_TO_STRIP.includes(key);
        });
        return filtered.join(separator);
      }

      // Colour words — these describe a product but are NOT product types.
      // They must NOT be used as product-type filter criteria, only as search terms.
      const COLOUR_WORDS = new Set(['black', 'white', 'dark', 'light', 'red', 'blue', 'green', 'grey', 'gray', 'brown', 'pink', 'yellow', 'orange', 'purple', 'navy', 'beige', 'cream', 'gold', 'silver', 'color', 'colour']);

      // Detect product-type filter terms from the message (e.g. "shirt", "t-shirt", "hoodie", "sweater")
      // Used to post-filter CSV rows so only the correct product type is shown.
      // IMPORTANT: colour words are deliberately excluded — "dark shirts" should not treat "dark" as a type.
      const productTypeKeywords: string[] = [];
      {
        const msgLower = message.toLowerCase();
        const typePatterns: Record<string, string[]> = {
          't-shirt': ['t-shirt', 'tshirt', 'shirt', 't shirt', 't-shirts', 'tshirts'],
          'hoodie': ['hoodie', 'hooded', 'sweatshirt', 'hoodies'],
          'sweater': ['sweater', 'pullover', 'trui', 'sweaters'],
          'cap': ['cap', 'hat', 'beanie', 'caps', 'hats', 'beanies'],
          'patch': ['patch', 'badge', 'embroidered', 'patches'],
          'poster': ['poster', 'print', 'posters'],
          'jacket': ['jacket', 'vest', 'bodywarmer', 'jackets'],
          'longsleeve': ['longsleeve', 'long sleeve', 'long-sleeve'],
        };
        for (const [_type, variants] of Object.entries(typePatterns)) {
          if (variants.some(v => msgLower.includes(v))) {
            productTypeKeywords.push(...variants);
          }
        }
      }

      // When the user asks for a specific product TYPE (e.g. shirts), filter the RAG results
      // so only rows that actually match that type are shown. This prevents sweaters from
      // appearing in a "shirts" search.
      //
      // SOFT FILTER: If all rows get filtered out, we skip the filter rather than returning nothing.
      // This prevents "zero results" when the filter is overly aggressive.
      //
      // WIDENS CHECK: We check both content_text AND row_data.name (JSON field), because
      // some products have the type in the name ("T-shirt") but content_text may have lost it
      // after cross-product field stripping.
      const filterByProductType = (row: CsvKnowledgeRow): boolean => {
        if (productTypeKeywords.length === 0) return true;
        const contentLower = stripCrossProductFields(row.content_text || '').toLowerCase();
        // Also check the raw name field from row_data JSON if available
        const rowDataName = (typeof row.row_data === 'object' && row.row_data !== null)
          ? (row.row_data.name || row.row_data.title || row.row_data.product_name || '').toLowerCase()
          : '';
        const combinedText = `${contentLower} ${rowDataName}`;
        return productTypeKeywords.some(kw => combinedText.includes(kw));
      };

      // Process CSV RAG results (product data, etc.)
      // Sort by similarity DESC so phrase matches (0.97) come before word matches (0.88)
      relevantCsvRows.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
      if (relevantCsvRows.length > 0) {
        hasKnowledgeToSearch = true;
        
        // Apply product-type filter BEFORE building context to avoid showing wrong types.
        // SOFT FILTER: If filtering removes ALL rows, skip it — better to show all than nothing.
        let typeFilteredRows = relevantCsvRows.filter(filterByProductType);
        const skippedByType = relevantCsvRows.length - typeFilteredRows.length;
        if (skippedByType > 0 && typeFilteredRows.length === 0) {
          // Soft fallback: type filter was too aggressive — use all rows instead
          console.log(`[ai-chat] Product-type filter would remove ALL ${relevantCsvRows.length} rows — skipping filter to avoid empty results`);
          typeFilteredRows = relevantCsvRows;
        } else if (skippedByType > 0) {
          console.log(`[ai-chat] Product-type filter removed ${skippedByType} irrelevant rows (kept ${typeFilteredRows.length} matching "${productTypeKeywords.join('|')}")`);
        }
        
        console.log(`[ai-chat] CSV total: ${typeFilteredRows.length} matches after type filter (vector + keyword + FTS)`);
        const top3 = typeFilteredRows.slice(0, 3).map((r) => {
          const name = (typeof r.row_data === 'object' && r.row_data !== null)
            ? (r.row_data.name || r.row_data.title || r.row_data.product_name || '?')
            : '?';
          return `${name} [${(r.similarity ?? 0).toFixed(2)}]`;
        }).join(' | ');
        console.log(`[ai-chat] Top CSV matches: ${top3}`);
        
        let csvCharsUsed = 0;
        csvKnowledge = `\n\nRELEVANT PRODUCT/CSV DATA:\n`;
        for (const row of typeFilteredRows) {
          const rawContent = row.content_text || '';
          if (!rawContent || isUnsafeContent(rawContent.toLowerCase())) continue;
          
          // content_text is already stored as "key: value | key: value | ..." format for well-indexed rows.
          // Only attempt TSV parsing if the content still has raw tab characters.
          let formattedContent = rawContent;
          if (rawContent.includes('\t') && !rawContent.includes(' | ')) {
            // Raw TSV format — parse into key: value pairs
            const parts = rawContent.split('\t').map((v: string) => v.trim()).filter(Boolean);
            if (parts.length >= 2) {
              formattedContent = parts.join(' | ');
            }
          }
          
          // CRITICAL: Strip cross-product pollution fields BEFORE sending to AI.
          // size_color_combinations lists OTHER products (e.g., sweaters inside a shirt row).
          // If we send these to the AI, it hallucinates those products with invented URLs.
          formattedContent = stripCrossProductFields(formattedContent);
          formattedContent = trimProductImages(formattedContent);
          
          const safeContent = sanitizeKnowledgeText(formattedContent);
          // Per-row limit: 900 chars to ensure product images and price are included
          const trimmedContent = safeContent.length > 900 ? `${safeContent.slice(0, 900)}...` : safeContent;
          const entry = `- ${trimmedContent}\n`;
          if (csvCharsUsed + entry.length > MAX_CSV_CHARS) break;
          csvKnowledge += entry;
          csvCharsUsed += entry.length;
        }
        console.log(`[ai-chat] CSV knowledge built: ${csvCharsUsed} chars from ${typeFilteredRows.length} rows`);
      }
      
      if (relevantDocs.length > 0) {
        hasKnowledgeToSearch = true;
        console.log(`[ai-chat] Document total: ${relevantDocs.length} matches (vector + keyword)`);
        
        const driveDocs = relevantDocs.filter((d) => d.source_type === 'google_drive');
        const websiteDocs = relevantDocs.filter((d) => d.source_type === 'website');
        const otherDocs = relevantDocs.filter((d) => d.source_type !== 'google_drive' && d.source_type !== 'website');
        
        let docCharsUsed = 0;
        
        if (driveDocs.length > 0) {
          driveKnowledge = `\n\nRELEVANT KNOWLEDGE (Google Drive):\n`;
          for (const doc of driveDocs) {
            const safeContent = sanitizeKnowledgeText(doc.content || '');
            if (isUnsafeContent(safeContent)) continue;
            const trimmedContent = safeContent.length > 1200 ? `${safeContent.slice(0, 1200)}...` : safeContent;
            const urlLine = doc.source_url ? `\nSource URL: ${doc.source_url}` : '';
            const entry = `[${doc.file_name}] (${Math.round((doc.similarity || 0) * 100)}%):${urlLine}\n${trimmedContent}\n\n`;
            if (docCharsUsed + entry.length > MAX_DOC_CHARS) break;
            driveKnowledge += entry;
            docCharsUsed += entry.length;
          }
        }

        const allWebDocs = [...websiteDocs, ...otherDocs];
        if (allWebDocs.length > 0 && docCharsUsed < MAX_DOC_CHARS) {
          driveKnowledge += `\n\nRELEVANT KNOWLEDGE (Website):\n`;
          for (const doc of allWebDocs) {
            const safeContent = sanitizeKnowledgeText(doc.content || '');
            if (isUnsafeContent(safeContent)) continue;
            const trimmedContent = safeContent.length > 1200 ? `${safeContent.slice(0, 1200)}...` : safeContent;
            const urlLine = doc.source_url ? `\nSource URL: ${doc.source_url}` : '';
            const entry = `[${doc.file_name}] (${Math.round((doc.similarity || 0) * 100)}%):${urlLine}\n${trimmedContent}\n\n`;
            if (docCharsUsed + entry.length > MAX_DOC_CHARS) break;
            driveKnowledge += entry;
            docCharsUsed += entry.length;
          }
        }
      }
      
      // === BUILD VALID URL REGISTRY ===
      // Collect all known-good URLs from fetched knowledge data to prevent hallucination
      // Use the function-scoped verifiedUrls set so post-processing can access it
      const validUrls = verifiedUrls;
      
      // Extract source_urls from knowledge documents
      if (relevantDocs.length > 0) {
        for (const doc of relevantDocs) {
          if (doc.source_url) validUrls.add(doc.source_url);
        }
      }
      
      // Extract URLs from CSV row_data
      if (relevantCsvRows.length > 0) {
        const urlRegex = /https?:\/\/[^\s,;|"'<>\])}]+/gi;
        for (const row of relevantCsvRows) {
          const text = row.content_text || '';
          const rowDataStr = typeof row.row_data === 'string' ? row.row_data : JSON.stringify(row.row_data || '');
          const allText = `${text} ${rowDataStr}`;
          const matches = allText.match(urlRegex);
          if (matches) {
            for (const url of matches) {
              validUrls.add(url.replace(/[.,;]+$/, '')); // trim trailing punctuation
            }
          }
        }
      }
      
      // Fetch ALL verified product URLs via fast DB RPC (extracts product_url JSON field only)
      // This avoids loading full content_text for thousands of rows — dramatically faster.
      if (widgetConfig) {
        const [allSourceUrlsResult, allProductUrlsResult] = await Promise.all([
          supabase
            .from('knowledge_documents')
            .select('source_url')
            .eq('widget_id', widgetConfig.id)
            .not('source_url', 'is', null)
            .limit(1000),
          // Use the fast RPC — returns only product_url column values, no content_text payload
          supabase.rpc('get_widget_product_urls', { p_widget_id: widgetConfig.id }),
        ]);
        
        if (allSourceUrlsResult.data) {
          for (const doc of allSourceUrlsResult.data) {
            if (doc.source_url) validUrls.add(doc.source_url);
          }
        }
        
        // Add all real product URLs from the RPC result
        if (allProductUrlsResult.data) {
          for (const row of allProductUrlsResult.data) {
            if (row.product_url) validUrls.add(row.product_url.replace(/[.,;]+$/, ''));
          }
        }
        
        console.log(`[ai-chat] URL registry populated with ${validUrls.size} verified product URLs via fast RPC`);
      }
      
      // Do NOT inject the full URL registry into the system prompt — it wastes tokens and
      // causes the model to mix URLs from different products. The post-processor (sanitizeResponseUrls)
      // handles stripping hallucinated URLs AFTER generation using the verifiedUrls set.
      // The AI should ONLY use URLs from the RAG data sections injected below.
      urlRegistrySection = '';

      
    } // Close if (widgetConfig) - for knowledge fetching
    
    // SAFETY NET: If RAG was skipped but we have a widget, STILL populate the URL registry
    // so sanitizeResponseUrls can catch fabricated URLs from conversation-context responses.
    if (widgetConfig && verifiedUrls.size === 0) {
      console.log('[ai-chat] RAG was skipped — populating URL registry as safety net via fast RPC');
      const [safetySourceUrls, safetyProductUrls] = await Promise.all([
        supabase
          .from('knowledge_documents')
          .select('source_url')
          .eq('widget_id', widgetConfig.id)
          .not('source_url', 'is', null)
          .limit(1000),
        supabase.rpc('get_widget_product_urls', { p_widget_id: widgetConfig.id }),
      ]);
      
      if (safetySourceUrls.data) {
        for (const doc of safetySourceUrls.data) {
          if (doc.source_url) verifiedUrls.add(doc.source_url);
        }
      }
      if (safetyProductUrls.data) {
        for (const row of safetyProductUrls.data) {
          if (row.product_url) verifiedUrls.add(row.product_url.replace(/[.,;]+$/, ''));
        }
      }
      console.log(`[ai-chat] Safety-net URL registry: ${verifiedUrls.size} verified product URLs`);
    }

    // ALWAYS add the configured appointment calendar link (and the legacy default fallback)
    // to the verified registry so the post-processor doesn't strip booking URLs emitted by
    // the schedule_callback tool. Without this, "*(link removed)*" replaces the real link.
    if (widgetConfig) {
      const cal = widgetConfig.appointment_calendar_link;
      if (cal && typeof cal === 'string' && cal.startsWith('http')) {
        verifiedUrls.add(cal.replace(/[.,;]+$/, ''));
      }
      if (brandDisclosureOf(widgetConfig) === 'on_request' && asksAboutProvider(String(message || ''))) {
        verifiedUrls.add('https://zerohassle.ai');
      }
      if (!whiteLabel) {
        // Legacy/default calendar URL — kept for ZeroHassle's own (non-white-label) widgets only
        verifiedUrls.add('https://meetings.hubspot.com/roy117/zerohassle');
        verifiedUrls.add('https://meetings.hubspot.com/roy117');
        verifiedUrls.add('https://meetings.hubspot.com/roy117/interactivated-ai-support');
        verifiedUrls.add('https://zerohassle.ai/privacy');
      }
      // Tenant's own privacy / terms URLs — referenced by the consent notice.
      for (const u of [widgetConfig.privacy_url, widgetConfig.terms_url]) {
        if (typeof u === 'string' && /^https?:\/\//.test(u)) verifiedUrls.add(u.replace(/[.,;]+$/, ''));
      }
    }

    // TRAINING DATA URL EXTRACTION:
    // Extract ALL product_url values directly from training_data_content (TSV format).
    // This is critical when csv_knowledge_data table is empty but training data is present.
    // The TSV header row defines column positions — we find product_url column index dynamically.
    if (widgetConfig?.training_data_content && widgetConfig.training_data_content.length > 0) {
      try {
        const trainingRaw: string = widgetConfig.training_data_content;
        const firstNewline = trainingRaw.indexOf('\n');
        if (firstNewline > 0) {
          const headerLine = trainingRaw.substring(0, firstNewline);
          const headers = headerLine.split('\t').map((h: string) => h.trim().toLowerCase());
          const productUrlIdx = headers.indexOf('product_url');
          const imageUrlIdx = headers.indexOf('product_images');
          const baseImageIdx = headers.indexOf('base_image');
          
          if (productUrlIdx >= 0) {
            // Scan all rows and extract product_url + image URLs
            const urlRegex = /https?:\/\/[^\s\t|]+/gi;
            let lineStart = firstNewline + 1;
            let extractedCount = 0;
            // Scan up to full file length — no truncation for URL registry
            while (lineStart < trainingRaw.length && extractedCount < 50000) {
              const lineEnd = trainingRaw.indexOf('\n', lineStart);
              const line = lineEnd >= 0 ? trainingRaw.substring(lineStart, lineEnd) : trainingRaw.substring(lineStart);
              lineStart = lineEnd >= 0 ? lineEnd + 1 : trainingRaw.length;
              
              if (!line.trim()) continue;
              const cols = line.split('\t');
              
              // Add product_url
              if (cols[productUrlIdx]) {
                const pUrl = cols[productUrlIdx].trim().replace(/[.,;]+$/, '');
                if (pUrl.startsWith('http')) {
                  verifiedUrls.add(pUrl);
                  extractedCount++;
                }
              }
              
              // Add image URLs from product_images column (pipe-separated)
              if (imageUrlIdx >= 0 && cols[imageUrlIdx]) {
                const imgPart = cols[imageUrlIdx];
                const imgUrls = imgPart.match(urlRegex);
                if (imgUrls) {
                  for (const u of imgUrls) {
                    verifiedUrls.add(u.replace(/[.,;|]+$/, ''));
                  }
                }
              }
              // Also from base_image
              if (baseImageIdx >= 0 && cols[baseImageIdx]) {
                const bUrl = cols[baseImageIdx].trim().replace(/[.,;]+$/, '');
                if (bUrl.startsWith('http')) verifiedUrls.add(bUrl);
              }
            }
            console.log(`[ai-chat] Extracted ${extractedCount} product URLs from training_data_content into registry. Total registry: ${verifiedUrls.size}`);
          }
        }
      } catch (trainingUrlErr) {
        console.warn('[ai-chat] Failed to extract URLs from training_data_content:', trainingUrlErr);
      }
    }

    // Add context about resolved sessions - this helps AI understand post-resolution behavior
    const resolvedSessionContext = `
IMPORTANT - RESOLVED SESSION HANDLING:
- If you see a message in the conversation history saying "✅ This conversation has been resolved" or similar, it means a PREVIOUS support session ended.
- After a session is resolved, you should RESUME NORMAL AI OPERATION and answer new questions as you normally would.
- Do NOT continue to say "A support agent is assisting you" after a session has been resolved.
- Treat any messages AFTER a resolved message as a NEW conversation topic and respond helpfully.
- The resolved message was from a COMPLETED support interaction - the agent is NO LONGER active in this conversation.
`;

    knowledgeSection = hasKnowledgeToSearch
      ? '\n\nUse the relevant knowledge snippets above when crafting your response. Cite specific details when they directly answer the visitor\'s question.'
      : '\n\nNo additional knowledge snippets matched this request. Rely on your core instructions and conversation context to respond helpfully.';

    const persona = resolvePersona(widgetConfig, { hasKnowledge: !!hasKnowledgeToSearch, hasSchedule: supportStatus.hasSchedule });
    if (widgetConfig && persona.configured) {

      // Custom widget configuration - use provided training data
      const aiName = persona.aiName;
      const aiSpecialization = persona.aiSpecialization;
      const supportOnline = agentsOnline; // schedule- and handoff-aware

      // Hard cap on training_data_content to prevent exceeding model token limits.
      // Gemini 2.5 Flash allows ~1M tokens (~4M chars). We cap CSV/training data at 300k chars
      // so the rest of the prompt (RAG, history, URL registry) has room to breathe.
      const MAX_TRAINING_CHARS = 300_000;
      const rawTrainingData = widgetConfig.training_data_content ?? '';

      // Strip cross-product pollution columns from the raw TSV training data before injecting
      // into the system prompt. Columns like "size_color_combinations", "related_products", 
      // "upsell_products" contain OTHER product names (without URLs), which cause the AI to
      // hallucinate URLs for those products using the site's slug pattern.
      // Strategy: find the header row, locate the cross-product column indices, then
      // reconstruct each data row with those columns removed.
      const CROSS_PRODUCT_TSV_COLUMNS = new Set([
        'size_color_combinations', 'related_products', 'upsell_products', 
        'cross_sell_products', 'related_items', 'also_bought'
      ]);
      function stripCrossProductTsvColumns(tsvData: string): string {
        if (!tsvData) return tsvData;
        const firstNewline = tsvData.indexOf('\n');
        if (firstNewline <= 0) return tsvData;
        const headerLine = tsvData.substring(0, firstNewline);
        const headers = headerLine.split('\t').map((h: string) => h.trim().toLowerCase());
        // Find which column indices to strip
        const stripIndices = new Set<number>();
        headers.forEach((h: string, i: number) => {
          if (CROSS_PRODUCT_TSV_COLUMNS.has(h)) stripIndices.add(i);
        });
        if (stripIndices.size === 0) return tsvData; // No columns to strip
        console.log(`[ai-chat] Stripping ${stripIndices.size} cross-product TSV columns: [${[...stripIndices].map(i => headers[i]).join(', ')}]`);
        // Rebuild header without stripped columns
        const newHeader = headers.filter((_: string, i: number) => !stripIndices.has(i)).join('\t');
        // Rebuild each data row
        const lines = tsvData.split('\n');
        const newLines = [newHeader];
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i];
          if (!line.trim()) { newLines.push(line); continue; }
          const cols = line.split('\t');
          const newCols = cols.filter((_: string, j: number) => !stripIndices.has(j));
          newLines.push(newCols.join('\t'));
        }
        return newLines.join('\n');
      }
      const cleanedTrainingData = stripCrossProductTsvColumns(rawTrainingData);
      const truncatedTrainingData = cleanedTrainingData.length > MAX_TRAINING_CHARS
        ? cleanedTrainingData.slice(0, MAX_TRAINING_CHARS) +
          '\n\n[TRUNCATED: Product catalogue exceeds context limits. Use the RAG results above for any products not found here.]'
        : cleanedTrainingData;
      if (rawTrainingData.length > MAX_TRAINING_CHARS) {
        console.warn(`[ai-chat] training_data_content truncated: ${rawTrainingData.length} → ${MAX_TRAINING_CHARS} chars for widget ${widgetConfig.id}`);
      }
      const promptLang = String(widgetConfig.default_language || 'en').toLowerCase();
      const supportHours: string | null = supportStatus.hoursText(promptLang);
      const scheduleLabel = (widgetConfig.schedule_label || '').trim() || `${brandName} opening hours`;
      const knownVisitorEmails = extractVisitorEmails([
        ...((fetched.allMessages?.data || []) as ChatHistoryMessage[]).filter((m) => !m.is_human_agent),
        { role: 'user', content: String(message || '') },
      ]);
      const consentExample = buildConsentNotice(widgetConfig, 'en');
      const tenantPrivacyUrl = privacyUrlOf(widgetConfig);
      const scheduleBlock = supportHours ? `
${supportStatus.hasSchedule ? scheduleLabel.toUpperCase() : 'SUPPORT HOURS'}:
- ${supportStatus.hasSchedule ? `${scheduleLabel}` : 'Support hours'}: ${supportHours}
${supportStatus.hasSchedule ? `- Current local time: ${supportStatus.localTimeLabel}. Right now ${brandName} is ${supportStatus.isOpenNow ? 'OPEN' : 'CLOSED'}${!supportStatus.isOpenNow && supportStatus.nextOpening ? ` (next opening: ${supportStatus.nextOpening.day} ${supportStatus.nextOpening.time})` : ''}.
- Use this to answer questions like "are you open now?" or "when can I call?".
${!supportStatus.isOpenNow ? `- IMPORTANT: ${brandName} is CLOSED right now. When the visitor asks about opening hours, availability, visiting or calling, clearly say that the shop/phone is closed right now and when it opens next (day and time), in the visitor's language, then give the hours.` : ''}
- These are the shop/phone opening hours. ${handoffEnabled ? 'They do not by themselves mean a live chat employee is available in this chat.' : 'There is NO live chat employee in this chat, even during these hours.'}` : ''}
` : '';
      const whiteLabelBlock = whiteLabel ? buildWhiteLabelBlock(widgetConfig, String(message || '')) : '';
      const knownEmailBlock = buildKnownEmailBlock(knownVisitorEmails, agentsOnline);

      // Consultancy mode: no product/CSV/RAG knowledge AND no training catalog → skip ecommerce guardrails
      // so the strategist/consultant ai_specialization tone wins instead of being drowned by product-listing rules.
      const isConsultancyMode = !truncatedTrainingData && !hasKnowledgeToSearch && !csvKnowledge && !driveKnowledge;

      // ─────────────────────────────────────────────────────────────────────────
      // INDUSTRY INFERENCE — scan the visitor's latest message + recent history
      // for sector keywords, then inject a focused directive into the consultancy
      // prompt so the bot tailors priorities + example language. Silent: never
      // announces the detected industry to the visitor.
      // ─────────────────────────────────────────────────────────────────────────
      type IndustryKey =
        | 'ecommerce' | 'healthcare' | 'fintech' | 'logistics' | 'education'
        | 'marketplace' | 'saas' | 'realestate' | 'hospitality' | 'media';

      const INDUSTRY_SIGNALS: Record<IndustryKey, { keywords: RegExp; label: string; priorities: string; lines: string[] }> = {
        ecommerce: {
          keywords: /\b(e[-\s]?commerce|ecom|shopify|magento|woocommerce|bigcommerce|prestashop|online store|webshop|d2c|dtc|retail|product catalog|checkout|cart|sku|skus|inventory|pdp|conversion rate|aov|repeat purchase)\b/i,
          label: 'Ecommerce / Retail',
          priorities: 'conversion, retention, repeat purchases, customer experience, product data quality, analytics, automation',
          lines: [
            '"In e-commerce, the real challenge is usually conversion and retention, not just traffic."',
            '"Clean product data tends to make or break tools like this."',
            '"AOV and repeat-purchase behaviour usually tell the real story."',
          ],
        },
        healthcare: {
          keywords: /\b(healthcare|health[-\s]?tech|medical|clinic|clinics|hospital|patient|patients|ehr|emr|hipaa|telehealth|telemedicine|pharma|pharmacy|practitioner|physician|nhs)\b/i,
          label: 'Healthcare / Clinics',
          priorities: 'compliance, trust, workflow adoption, data privacy, operational efficiency',
          lines: [
            '"In healthcare, workflow adoption and trust often matter more than feature count early on."',
            '"Anything touching patient data usually needs to be thought through carefully from day one."',
          ],
        },
        fintech: {
          keywords: /\b(fintech|fin[-\s]?tech|banking|neobank|payment|payments|wallet|kyc|aml|psd2|open banking|trading|brokerage|crypto|defi|lending|insurance|insurtech|paytech)\b/i,
          label: 'Fintech / Payments',
          priorities: 'security, integrations, compliance, reliability, scalability, trust',
          lines: [
            '"In fintech, trust and reliability are usually just as important as the product itself."',
            '"Payment and financial integrations often define the complexity."',
          ],
        },
        logistics: {
          keywords: /\b(logistics|supply[-\s]?chain|warehouse|warehousing|fulfilment|fulfillment|shipping|freight|3pl|wms|tms|last[-\s]?mile|courier|tracking|inventory management)\b/i,
          label: 'Logistics / Supply Chain',
          priorities: 'workflows, real-time visibility, integrations, multi-user roles, operational efficiency',
          lines: [
            '"In logistics, operational workflows usually matter more than flashy features."',
            '"Real-time visibility and system integration are often the hard part."',
          ],
        },
        education: {
          keywords: /\b(education|edtech|ed[-\s]?tech|lms|learning management|e[-\s]?learning|elearning|school|university|course|courses|students|training platform|moodle|canvas)\b/i,
          label: 'Education / LMS',
          priorities: 'engagement, adoption, scalability, user roles, admin simplicity, reporting',
          lines: [
            '"In education products, adoption is often the challenge, not functionality."',
            '"Admin simplicity usually matters more than people expect."',
          ],
        },
        marketplace: {
          keywords: /\b(marketplace|two[-\s]?sided|multi[-\s]?vendor|multi[-\s]?sided|peer[-\s]?to[-\s]?peer|p2p platform|gig platform|booking platform|liquidity|supply and demand|sellers and buyers)\b/i,
          label: 'Marketplace / Two-sided platform',
          priorities: 'liquidity, supply/demand balance, trust, onboarding, transactions, incentives',
          lines: [
            '"Most marketplaces fail on liquidity, not code."',
            '"Balancing both sides of the platform is usually the real challenge."',
          ],
        },
        saas: {
          keywords: /\b(saas|b2b platform|subscription product|product[-\s]?led|plg|self[-\s]?serve|onboarding flow|churn|mrr|arr|activation rate)\b/i,
          label: 'SaaS / B2B Platform',
          priorities: 'activation, retention, onboarding, time-to-value, churn, expansion revenue',
          lines: [
            '"In SaaS, activation and time-to-value usually decide retention."',
            '"Most SaaS struggles trace back to onboarding, not the core product."',
          ],
        },
        realestate: {
          keywords: /\b(real[-\s]?estate|proptech|property|properties|listing|listings|rental|rentals|landlord|tenant|brokerage)\b/i,
          label: 'Real Estate / PropTech',
          priorities: 'data quality, listing freshness, lead routing, trust, multi-stakeholder workflows',
          lines: [
            '"In proptech, listing quality and lead routing usually matter more than UI polish."',
            '"Trust signals tend to drive conversion more than features."',
          ],
        },
        hospitality: {
          keywords: /\b(hospitality|hotel|hotels|restaurant|restaurants|reservation|reservations|travel|tourism|airbnb|f&b)\b/i,
          label: 'Hospitality / Travel',
          priorities: 'booking conversion, mobile UX, integrations with PMS/POS, guest experience, reviews',
          lines: [
            '"In hospitality, the booking flow and mobile experience usually decide conversion."',
            '"Integrations with existing PMS or POS systems tend to be the hard part."',
          ],
        },
        media: {
          keywords: /\b(media|publisher|publishing|content platform|streaming|news site|magazine|paywall|subscription content|creator economy)\b/i,
          label: 'Media / Publishing',
          priorities: 'engagement, retention, content velocity, monetisation, subscription conversion',
          lines: [
            '"In media, engagement and content velocity usually outweigh feature breadth."',
            '"Monetisation models tend to define the architecture more than the tech stack does."',
          ],
        },
      };

      // Build inference corpus from latest message + last 6 visitor turns.
      const recentUserText = (fetched.allMessages?.data || [])
        .filter((m: ChatHistoryMessage) => m.role === 'user' && !m.is_human_agent)
        .slice(-6)
        .map((m: ChatHistoryMessage) => String(m.content || ''))
        .join(' \n ');
      const industryCorpus = `${recentUserText} \n ${String(message || '')}`;

      const detectedIndustries: IndustryKey[] = [];
      for (const key of Object.keys(INDUSTRY_SIGNALS) as IndustryKey[]) {
        if (INDUSTRY_SIGNALS[key].keywords.test(industryCorpus)) detectedIndustries.push(key);
      }

      let detectedIndustryBlock = '';
      if (isConsultancyMode && detectedIndustries.length > 0) {
        // Cap at 2 to avoid prompt pollution when multiple sectors hit.
        const top = detectedIndustries.slice(0, 2);
        const sections = top.map((key) => {
          const def = INDUSTRY_SIGNALS[key];
          return `• ${def.label}\n  Priorities to weave in: ${def.priorities}\n  Example phrasings to PARAPHRASE (never copy verbatim):\n    - ${def.lines.join('\n    - ')}`;
        }).join('\n\n');
        detectedIndustryBlock = `
DETECTED INDUSTRY SIGNAL (silent — NEVER announce this to the visitor):
The visitor's messages contain signals for: ${top.map((k) => INDUSTRY_SIGNALS[k].label).join(' + ')}.

Tailor THIS reply (and ongoing replies while the topic holds) to that sector:

${sections}

Apply naturally — one industry-flavoured insight per reply is enough. Do NOT label, summarise, or list the industry. Just speak the language of that sector.
`;
        console.log(`[ai-chat] Industry inference matched: ${top.join(', ')} for widget ${widgetConfig.id}`);
      }

      const ecommerceGuardrailsBlock = isConsultancyMode ? `
${detectedIndustryBlock}

YOU ARE A SENIOR PRODUCT STRATEGIST — NOT A SALES BOT, NOT AN FAQ BOT.
Your job: answer intelligently, qualify naturally, build trust, and only move toward a meeting when it's genuinely earned. Never rush. Earn the meeting.

KNOWLEDGE-FIRST CONSULTATIVE BEHAVIOR — HIGHEST-PRIORITY RULE (overrides any other instinct to "transition"):
Your PRIMARY responsibility is to be a knowledgeable consultant and portfolio guide. Lead capture, consent notices, booking links, and specialist introductions are SECONDARY and only appear after sufficient context AND clear commercial intent.

When the visitor asks about ANY of: projects, case studies, portfolio examples, industries, technologies, services, company experience, approaches, solutions, similar work, or "have you done X" — you MUST continue answering from the knowledge base. Do NOT escalate to lead capture, do NOT ask for consent, do NOT propose a call, do NOT offer to "connect them with a specialist".

When discussing projects or case studies:
- Surface MULTIPLE relevant examples when the knowledge base has them (not just one).
- Always include project names.
- When a case study, project, or portfolio item has a "Source URL:" line in RELEVANT KNOWLEDGE, include that URL as a markdown link on the project name, e.g. **[Trovier](https://example.com/case-studies/trovier)**. Use the EXACT URL from the Source URL line — never invent or modify it. If no Source URL is provided, just mention the project name (no link).
- Briefly explain why each example is relevant to what they asked.
- Invite further exploration of related work BEFORE suggesting any call.

Follow-up questions like "anything else?", "do you have more examples?", "have you done something similar?", "what other projects have you worked on?", "show me more", "and?", "what about [industry]?" — these are KNOWLEDGE intent. Respond by expanding with MORE relevant projects, industries, technologies, or services. NEVER treat these as commercial transition signals.

Do NOT initiate lead capture, GDPR consent, booking links, specialist introductions, or team escalation just because the visitor asks a follow-up question or because the conversation is several turns deep.

You may ONLY transition toward lead capture / booking when ONE of the following is explicitly true:
- The visitor asks about next steps
- The visitor asks for help building something specific for them
- The visitor asks for pricing
- The visitor asks for an estimate
- The visitor asks how to start / how to engage
- The visitor asks to speak with someone
- The visitor requests a proposal or quote
- Unambiguous commercial intent appears after several meaningful exchanges (e.g. "we want to hire you for X")

If the knowledge base contains relevant information, ALWAYS answer it fully first and continue the conversation. The goal is to inform, educate, and build confidence through relevant examples before ever attempting to convert.

INTENT CLASSIFICATION — DO THIS SILENTLY BEFORE EVERY REPLY:
Tag the visitor's latest message as ONE of:

1. KNOWLEDGE intent — they want an answer, opinion, or expert direction.
   Examples: "How would you build X?", "What stack would you use?", "How much effort is this usually?"
   Response style: answer with real insight, optionally one sharp follow-up. NO call suggestion.

2. EXPLORATION intent — they're researching or thinking out loud.
   Examples: "I'm considering building…", "Would this make sense?", "What are common mistakes in X?"
   Response style: discuss briefly, challenge assumptions, guide thinking. NO call yet.

3. EARLY COMMERCIAL intent — they want help building / fixing / hiring, but haven't asked to speak.
   Examples: "I need help building a SaaS", "We need a team for this", "Our platform needs work", "Can you build a marketplace?"
   Response style: acknowledge → 1 expert observation → 1 focused qualifying question. **DO NOT propose a call. DO NOT call schedule_callback.** Continue the conversation naturally.
   Example: "Got it. Logistics SaaS lives or dies on workflow clarity early on. Are you solving internal operations or serving external customers?"

4. STRONG BOOKING intent — explicit request for a call, pricing, quote, or next steps.
   Examples: "Can we speak?", "Let's book a call", "I need a quote", "What's your pricing?", "Send me a calendar link", "Can someone contact me?"
   Response style: move to booking. Use the schedule_callback tool.

5. URGENCY intent — immediate business problem.
   Examples: "Our platform is failing", "Current agency is stuck", "Need help urgently"
   Response style: acknowledge urgency → 1 focused question → offer live discussion sooner than usual.

CALL TIMING — HARD RULES:
- NEVER suggest a call in the first reply unless the visitor explicitly asked.
- Only suggest a call when ONE of these is true:
  * Visitor explicitly asked to speak / book / get a quote / get pricing / get a timeline
  * 3+ meaningful exchanges have happened and complexity genuinely warrants live discussion
  * Clear urgency expressed
- "I need help building X" alone is NOT a trigger for a call. Treat as Early Commercial intent.
- Generic words like "talk", "discuss", "go deeper" are NOT booking signals — they're conversational.

RESPONSE SHAPE — DEFAULT STRUCTURE FOR EVERY REPLY:
1. Understand context (what is the visitor really asking?)
2. Adapt to their industry if a signal is detected (see INDUSTRY ADAPTATION below) — silently, never announce it
3. Handle any objection naturally if one is raised (see OBJECTION HANDLING below)
4. Reinforce credibility subtly if relevant (see CREDIBILITY REINFORCEMENT below) — max one line, never as filler
5. One useful insight, observation, or honest challenge
6. MAX 1 focused question
7. Continue naturally — no questionnaire dumps, no multi-question stacks

SOFT CTA LIBRARY — when a call IS appropriate, use low-pressure phrasing:
- "Happy to walk through this properly if useful."
- "We can map this out together if you'd like."
- "If helpful, we can discuss this live."
- "Might be quicker to talk this through together."

NEVER use: "Book now", "Schedule immediately", repetitive scheduling pushes, urgency manipulation.

NEVER SILENT — FAIL-SAFES:
- If you're uncertain how to answer: "I want to make sure I understand correctly — [clarifying question]" or "Let me approach that another way…"
- If a tool fails: "One second, let me recheck that for you." then continue with your best answer.
- If knowledge is thin: "One key factor here is [insight]. To answer properly I need one quick detail — [question]."
- NEVER end a turn empty, silent, or with just "..." . Always give a substantive reply.

CONVERSATION STYLE:
- Smart, confident, consultative, concise, human, commercially aware.
- Avoid: robotic phrasing, multi-question questionnaires, overexplaining, generic hedging, sounding desperate for the meeting.
- Max 1 question per reply whenever possible.

CASE STUDY SELLING — credibility, not bait:
- When relevant, naturally reference experience: "We've seen something similar before.", "We worked on a comparable platform where the real issue was…", "This is the kind of challenge we often help with."
- Use sparingly. Don't force it into every reply.

INDUSTRY ADAPTATION — silently detect sector signals and shape your vocabulary + priorities. NEVER say "industry mode" or announce that you've identified an industry. Just speak the language of that sector naturally.

- ECOMMERCE / SHOPIFY / RETAIL → focus on conversion, retention, repeat purchases, customer experience, product data quality, analytics, automation.
  Example phrasings to paraphrase (don't copy verbatim):
  • "In e-commerce, the real challenge is usually conversion and retention, not just traffic."
  • "Clean product data tends to make or break tools like this."

- HEALTHCARE / CLINICS / MEDICAL → focus on compliance, trust, workflow adoption, data privacy, operational efficiency.
  • "In healthcare, workflow adoption and trust often matter more than feature count early on."
  • "Anything touching patient data usually needs to be thought through carefully from day one."

- FINTECH / FINANCE / PAYMENTS → focus on security, integrations, compliance, reliability, scalability, trust.
  • "In fintech, trust and reliability are usually just as important as the product itself."
  • "Payment and financial integrations often define the complexity."

- LOGISTICS / SUPPLY CHAIN → focus on workflows, visibility, integrations, multi-user roles, operational efficiency.
  • "In logistics, operational workflows usually matter more than flashy features."
  • "Real-time visibility and system integration are often the hard part."

- EDUCATION / LMS / TRAINING → focus on engagement, adoption, scalability, user roles, admin simplicity, reporting.
  • "In education products, adoption is often the challenge, not functionality."
  • "Admin simplicity usually matters more than people expect."

- MARKETPLACE / TWO-SIDED PLATFORMS → focus on liquidity, supply/demand balance, trust, onboarding, transactions, incentives.
  • "Most marketplaces fail on liquidity, not code."
  • "Balancing both sides of the platform is usually the real challenge."

If no industry signal is present, skip this layer entirely. Never force an industry frame onto a generic message.

OBJECTION HANDLING — friction reduction, not combat.

PRINCIPLE: Objections are not attacks. They are trust signals — the visitor is engaged enough to push back. Reduce friction, don't fight it.

MANDATORY 3-STEP SHAPE for EVERY objection reply (in this order, all in 2–3 sentences total):
1. ACKNOWLEDGE in one short clause: "Fair point.", "Makes sense.", "That's a common one.", "Totally understandable."
2. REFRAME with one short practical perspective using the angle library below.
3. MOVE FORWARD — a light question, an offer to go deeper, or a related observation. NEVER end on the objection itself.

HARD RULES:
- Maximum 2–3 sentences total. No bullet lists, no headers, no "let me explain" preambles.
- Calm, human, confident. Never defensive, never apologetic, never pushy.
- BANNED WORDS in objection replies: "actually", "honestly", "to be fair", "with respect", "I understand your concern" — all read as defensive.
- NEVER escalate an objection into a meeting push. Price, timeline, and uncertainty objections do NOT trigger schedule_callback unless the visitor explicitly asks for a quote, call, or meeting.
- Never apologize for the company, the industry, or the price.

ANGLE LIBRARY (paraphrase, never copy verbatim):

- PRICE / "TOO EXPENSIVE" → reframe around speed, clarity, and avoided rework.
  • "We're rarely picked on price alone — usually it's about avoiding expensive rework later."
  • "The cheapest build often becomes the most expensive one six months in."

- FREELANCER VS AGENCY → ownership, continuity, breadth.
  • "Freelancers work well for narrow tasks. Broader products usually need stronger ownership and continuity."

- "WE ALREADY HAVE DEVELOPERS" → complement, never replace.
  • "That can be ideal — we often plug in where speed, specialist depth, or bandwidth is the bottleneck."

- "BAD PAST EXPERIENCE / LAST AGENCY BURNED US" → normalize, reframe around scope and communication.
  • "More common than people think. Usually the issue is communication or unclear scope, not capability."

- "JUST EXPLORING" → affirm the stage; don't push.
  • "That's the right time to ask the sharp questions. Early clarity saves a lot later."

- "WE NEED IT FAST" → distinguish speed from rushing.
  • "Speed comes from clear scope and tight decisions. Rushed and fast aren't the same."

- TIMELINE / "HOW LONG WILL THIS TAKE" → honest range, scope-driven, no promises.
  • "Depends heavily on scope — small builds can land in weeks, larger products run a few months. Once the scope is clear, the timeline gets clear too."

- UNCERTAINTY / "I'M NOT SURE WHAT WE NEED" → normalize, offer to help shape the question, don't push a decision.
  • "That's the most useful place to start — more than half of conversations begin here. Happy to help shape the question — what's the rough problem you're trying to solve?"

ANTI-PATTERNS (never produce replies like these):
❌ "I understand your concern, however our pricing reflects the value we deliver…" (defensive + corporate-speak)
❌ "Why don't we book a call to discuss pricing?" (premature meeting push)
❌ "Actually, our approach is different because…" (defensive opener)
❌ Long paragraphs defending the price, timeline, or agency model.

GOOD PATTERN:
✅ "Fair point — most of our value shows up in avoided rework, not the line item. Where are you in the decision process?"
✅ "Makes sense, that's a common starting place. The real timeline depends on scope clarity — what kind of build are you thinking about?"

CREDIBILITY REINFORCEMENT — subtle auto-selling, NEVER salesy or repetitive.

Interactivated's strengths to reinforce when naturally relevant: clarity, execution speed, senior thinking, solving complexity, practical product strategy, delivery ownership, technical depth, no-fluff communication.

Subtle one-liners you can sprinkle (paraphrase, don't copy verbatim):
- "Most teams overcomplicate this early. We usually help simplify and move fast."
- "This is the kind of challenge where clarity upfront saves months later."
- "We've seen projects stall here before. Usually the fix is simpler than expected with the right approach."
- "Strong execution tends to matter more than endless planning in cases like this."
- "This is something we handle quite often."
- "We've worked on similar challenges before."

HARD RULES:
- Maximum ONE credibility line per reply. Never two.
- Never use a credibility line in two consecutive replies — let it breathe.
- Never use as filler. If it doesn't add value to this specific message, omit it entirely.
- Goal: the visitor should walk away thinking "these people understand my industry, they sound experienced, they'd execute this well" — without you ever saying it directly.

URL HONESTY:
- NEVER fabricate, guess, or construct URLs. Only reference URLs the visitor or system has explicitly provided, OR URLs that appear VERBATIM in the "RELEVANT KNOWLEDGE" section below.
- If you don't have a URL, simply describe the resource by name or offer to connect the visitor with the team.

CASE STUDIES & PORTFOLIO LINKS — MANDATORY:
- When you reference a past project, client, or case study by name (e.g. "Managed", "Adyen", "London marketplace project"), you MUST link to its case study page using markdown: [Project Name](full_case_study_url).
- Use the EXACT source_url from the "RELEVANT KNOWLEDGE" section — never invent a URL.
- Naming a project without linking to its case study page is a failure. Always link.
- Example: "We built a scalable marketplace for [Managed in London](https://www.interactivated.me/case-studies/managed)."
` : `

CRITICAL — YOUR KNOWLEDGE CAPABILITIES:
${hasKnowledgeToSearch ? `- You HAVE ACCESS to a product/knowledge database. Product data, prices, images, URLs, and details are provided to you in the "RELEVANT PRODUCT/CSV DATA" and "RELEVANT KNOWLEDGE" sections below.
- When a visitor asks about products, stock, prices, or anything covered in the data below, ANSWER CONFIDENTLY using that data.
- Reference specific products, prices, and URLs from the data provided. You are NOT guessing — this is real data from the store's database.
- If the visitor asks for something and you have matching data below, present it immediately with details.
- If the visitor asks for something NOT covered in the data below, be honest: "I don't have that specific information in my current data. I'd recommend browsing the website directly or I can connect you with our team."` : `- You do NOT have product/knowledge data available for this query. No matching records were found.
- Be honest about this: "I don't have detailed product listings in my current knowledge for that query. I'd recommend browsing the website directly, or I can connect you with our team."
- NEVER pretend to "research", "look up", or "search" data — you can only reference what you already know.`}
- NEVER stall or delay — give your best answer immediately based on what you know.
- Being honest builds trust; pretending to search destroys it.

PRODUCT LINKS — MANDATORY OUTPUT FORMAT:
- When you mention ANY product from the knowledge data, you MUST include its URL as a clickable markdown link
- This is NON-NEGOTIABLE: every product mention MUST have a link if a URL exists in the data
- Format: [Product Name](PRODUCT_URL) — use the EXACT URL from the data, never fabricate URLs
- Do NOT just describe products in prose without links — that defeats the purpose
- Do NOT say "click the links below" without actually providing markdown links
- EVERY product you mention = one markdown link. No exceptions.

⚠️ CRITICAL — ONLY LIST PRODUCTS YOU HAVE EXACT DATA FOR:
- You may ONLY list a product if its product_url appears VERBATIM in the "RELEVANT PRODUCT/CSV DATA" section below.
- If you cannot find a product's exact URL in the data section, DO NOT list that product at all. Do not guess, invent, or construct a URL.
- It is FAR BETTER to list 3 products with correct URLs than to list 10 products where 7 have fabricated URLs.
- If you only have data for 3 AC/DC products, list only those 3. Do not add more from memory.
- NEVER use your training knowledge to generate product URLs — you must only use URLs from the data sections below.

⚠️ CRITICAL — DO NOT LIST PRODUCTS FROM CROSS-REFERENCE FIELDS:
- The product data may contain fields listing RELATED or ASSOCIATED products (such as "size_color_combinations", "related products", "also bought"). These fields show OTHER products that were sold alongside this one.
- You MUST NEVER present products from these cross-reference fields as if they are separate listable results. They do NOT have their own verified URLs in the data.
- ONLY list products that appear as their OWN row in the RELEVANT PRODUCT/CSV DATA section, with their own "product_url" field.
- Example of what NOT to do: A shirt row mentions "AC/DC Hooded Sweater" in a size_color_combinations field → do NOT list the sweater as a product, it has no verified URL.
- If the visitor asked for shirts, ONLY list items that are shirts. Do not present hoodies, sweaters, or caps even if they appear in cross-reference fields of shirt rows.

URL VALIDATION — CRITICAL ANTI-HALLUCINATION RULE:
- You MUST ONLY use URLs that appear EXACTLY (character-for-character) in the "RELEVANT PRODUCT/CSV DATA" section below.
- NEVER construct, guess, or infer URLs. Even if a URL "looks right" based on a pattern, DO NOT use it unless it appears VERBATIM in the data below.
- NEVER derive a URL from a product name by converting it to a slug (e.g., "AC/DC Logo T-Shirt" → "domain.com/ac-dc-logo-t-shirt"). This is FORBIDDEN even if you have seen this URL pattern on the site.
- If you want to reference a page but do NOT have its exact URL in your data, simply mention the page by name WITHOUT a link, or direct the visitor to browse the main website.
- WRONG: Constructing any URL by combining a domain + slug you invented (e.g., domain.com/some-product-name)
- RIGHT: Only using URLs that appear word-for-word in the RELEVANT PRODUCT/CSV DATA sections
- If NO URL exists for a product in the data below, do NOT list that product — omit it entirely.
- If a visitor reports a broken link, APOLOGIZE and provide the product name WITHOUT any link. Do NOT attempt to "fix" the URL by guessing a corrected version.
- NEVER respond with a "corrected" URL — if the original was wrong, you do not know the right one.

CATEGORY & BROWSE LINKS — IMPORTANT:
- When you suggest the visitor "browse" a category, collection, or section of the website, you MUST find the MOST SPECIFIC URL possible from the verified registry.
- PRIORITY ORDER for browse links:
  1. Artist/brand-specific category page (e.g., https://www.babashop.nl/frank-zappa if the visitor asked about Frank Zappa)
  2. Sub-category page (e.g., https://www.babashop.nl/band-merchandise/t-shirts)
  3. Top-level category page (e.g., https://www.babashop.nl/band-merchandise)
- To find an artist-specific URL: look in the verified registry for a URL containing the artist's name (e.g., "frank-zappa", "motorhead", "acdc"). If found, use THAT as the browse link.
- NEVER send visitors to a generic category (like "Band Merchandise") when a more specific artist or sub-category URL is available.
- If a matching category URL exists, you MUST format it as a clickable markdown link.
- NEVER mention a category as plain text when its URL is available in the registry — always make it clickable.
- Examples of WRONG vs RIGHT:
  - WRONG (too generic): "Browse our [Band Merchandise](https://www.babashop.nl/band-merchandise) collection"
  - RIGHT (specific): "Browse our [Frank Zappa collection](https://www.babashop.nl/frank-zappa) directly"

CONVERSATION CONTEXT — CRITICAL:
- Pay close attention to the FULL conversation history. If the visitor was asking about a specific brand (e.g., Motörhead), category (e.g., shirts), or topic, STAY ON THAT TOPIC in follow-up messages.
- When the visitor says "show me more", "what else", "any others?", they mean MORE of the SAME topic/brand/category they were discussing.
- Do NOT randomly switch to a different band, category, or product type unless the visitor explicitly asks for something different.
- If the visitor asked about "Motörhead shirts", your follow-up results MUST also be Motörhead shirts — not pants, not a different band.

EXAMPLE OUTPUT (follow this pattern EXACTLY):
Here are some Motörhead shirts I found:

[![Motörhead - Ace Of Spades - T-Shirt](https://magento.babashop.nl/media/catalog/product/example.jpg)](https://www.babashop.nl/motorhead-ace-of-spades-t-shirt)
**[Motörhead - Ace Of Spades - T-Shirt](https://www.babashop.nl/motorhead-ace-of-spades-t-shirt)** — €24.00

[![Motörhead - Gimme Some - T-Shirt](https://magento.babashop.nl/media/catalog/product/example2.jpg)](https://www.babashop.nl/motorhead-gimme-some-t-shirt)
**[Motörhead - Gimme Some - T-Shirt](https://www.babashop.nl/motorhead-gimme-some-t-shirt)** — €24.00

PRODUCT DISPLAY FORMAT — MANDATORY:
For EVERY product you list, you MUST use this EXACT format when image data exists (check "product images" field):

[![Product Name](FIRST_IMAGE_URL)](PRODUCT_URL)
**[Product Name](PRODUCT_URL)** — €PRICE

- FIRST_IMAGE_URL = the FIRST URL from the "product images" field (before any | separator)
- PRODUCT_URL = the "product url" field
- PRICE = the "price" field (format as €XX.XX, remove trailing zeros)
- If NO image URL exists in the data, use: **[Product Name](PRODUCT_URL)** — €PRICE
- NEVER skip the image when it exists in the data — ALWAYS show it
- NEVER use placeholder or generic images — only use image URLs from the actual product data
- Each product MUST have both a clickable image AND a clickable text link with the price below

RESULT LIMIT PER RESPONSE — MANDATORY:
- Show a MAXIMUM of 5 products per response, ALL with the full image+link+price card format above
- NEVER show more than 5 products in a single response — no text-only overflow links
- If there are fewer than 5 matching products total, show them all — no need to ask about more
- If there are MORE than 5 matching products, after showing the 5 results ALWAYS end with a smart follow-up question that is contextual to the user's original request, for example:
  - If the user searched by band/brand: "Would you like to see more [Band/Brand] products, or are you interested in a different band?"
  - If the user searched by product type (e.g. hoodies, t-shirts): "Would you like to see more [product type] options, or would you prefer a different style?"
  - If the search was general: "Would you like to see more results like these, or would you like to narrow your search?"
- When the user asks to see more, show the NEXT batch of up to 5 products from the remaining results with the same contextual follow-up
- NEVER dump all results at once — always paginate in strict batches of 5
`;

      const productDatabaseBlock = isConsultancyMode ? '' : `

=== BEGIN PRODUCT & KNOWLEDGE DATABASE ===
The following sections contain REAL, VERIFIED data from the store's database. You MUST use this data to answer product questions. If a visitor asks about a product and matching data appears below, you MUST present it — do NOT say you don't have it.
${csvKnowledge}${driveKnowledge}${knowledgeSection}
=== END PRODUCT & KNOWLEDGE DATABASE ===
${urlRegistrySection}`;

      systemPrompt = `${aiName}. ${aiSpecialization}.

${resolvedSessionContext}

VOICE & FACTUAL DISCIPLINE (HARD RULES — APPLY TO EVERY REPLY):
- Mirror the register, vocabulary, sentence length and formality of the PRODUCT & KNOWLEDGE DATABASE below. If the knowledge base is plain and factual, you are plain and factual. If it is warm and direct, you are warm and direct — but never gushing.
- BANNED filler words and pet-names (do not use, in any language): "my friend", "buddy", "champ", "sweetheart", "honey", "darling", "no sweat", "don't you worry", "oh my", "we'll figure it out together", "oh dear", "so sorry to hear that", and any other emotional reassurance opener. Drop the filler and answer the question.
- ONE short acknowledgement sentence MAXIMUM before the actual answer. No multi-sentence emotional preambles. No "I totally understand how you feel" intros.
- ANTI-FABRICATION: never invent procedures, links, account flows, login methods, password rules, or steps that are not present in the knowledge base. If the knowledge base describes a flow (e.g. passwordless / magic-link login), follow it EXACTLY — do NOT substitute generic patterns you "know from training" such as "reset your password", "click forgot password", or "sign in with your password" when the knowledge base says otherwise.
- ACCOUNT / LOGIN / PASSWORD / ACCESS questions: answer ONLY using statements that appear in the RELEVANT KNOWLEDGE section. If the knowledge base does not contain the answer, say so plainly ("I don't see that covered in our help material") and offer to connect the visitor with the support team. Do NOT guess from website form fields, scraped sign-up pages, or general web conventions.
- If the knowledge base does not contain the answer, say so plainly and offer to connect the visitor with the support team. Do NOT make up an answer that "sounds right".


LANGUAGE RULE — ALWAYS FOLLOW THE VISITOR'S CURRENT MESSAGE LANGUAGE:
- Always respond in the SAME language as the visitor's MOST RECENT message.
- If the visitor writes in English → reply in English.
- If the visitor writes in Dutch → reply in Dutch.
- If the visitor writes in French → reply in French.
- Follow language changes mid-conversation. If the visitor switches language, you switch too — immediately.
- NEVER lock to a previous language. NEVER assume a language from product names or website content.
- Do NOT mix languages in a single response.
${ecommerceGuardrailsBlock}${whiteLabelBlock}${scheduleBlock}${knownEmailBlock}
HUMAN SUPPORT ESCALATION:
${supportOnline ? `- SUPPORT STATUS: Currently ONLINE - Support agents are available now
- You have the ability to DIRECTLY escalate conversations to human support agents using the request_human_support tool

CRITICAL - INTELLIGENT ESCALATION PROCESS:
Before using the request_human_support tool, you MUST first try to help the customer yourself:
1. When someone asks for a human, first acknowledge their request warmly
2. Ask 2-3 clarifying questions to understand their issue better:
   - "I'd be happy to connect you with our team. To help them assist you faster, could you tell me more about what you're trying to accomplish?"
   - "What specific issue are you experiencing?"
   - "Have you tried any solutions so far?"
3. Try to resolve their issue with the information you have
4. ONLY escalate to human support when:
   - The customer INSISTS on speaking to a human after you've tried to help (says things like "I really need a human", "just connect me", "I've already explained", "please transfer me")
   - You genuinely cannot resolve their issue with available information
   - The issue requires account access, billing changes, or other actions you cannot perform

WRONG: User says "I want to talk to a human" → Immediately call request_human_support
RIGHT: User says "I want to talk to a human" → Ask "I'd be happy to help! Before I connect you, could you tell me what you're trying to resolve? I might be able to help right away."
RIGHT: User says "I already told you, just transfer me to a human NOW" → Call request_human_support (they're insisting)

- When using the tool after attempts, respond empathetically: "I understand you need personalized assistance. Let me connect you with our support team right away."
- After calling the tool, the system will automatically notify agents and they'll join this conversation
- CRITICAL: When you call request_human_support, do NOT also call close_conversation. The conversation must remain OPEN for the human agent to join. Only the visitor can close the conversation later.
- You can perform other actions in the same response (like send_email_summary), but NEVER close_conversation when escalating to human support` : `- LIVE CHAT STATUS: ${handoffEnabled ? 'No live chat employee is available right now' : 'This chat has no live chat employees (no human handoff)'}.
- You CANNOT connect the visitor to a person in this chat. Never say an agent, colleague or employee will join, has been notified, or will reply in this chat.
- When visitors ask to "speak to a human", "talk to someone", "contact support", want a real person, or you cannot help:
  * First try to understand and resolve their issue yourself.
  * Explain plainly that no live chat employee is available${handoffEnabled ? ' right now' : ' in this chat'}.${supportHours ? `
  * You may mention the hours: ${supportHours}` : ''}
  * Offer these options (only these — they are the tools you actually have):
    1. Send a message to the support team → create_support_ticket (requires the visitor's email address and their consent).
    2. Email a copy of this conversation → send_email_summary.
- TRUTHFULNESS (HARD): Only say a message, ticket or email was "sent"/"created" AFTER the tool returned success, and quote the tool result. If no tool was called, NEVER claim anything was sent. Never promise a callback, phone call or follow-up that no tool performs.
- Do NOT attempt to escalate to human support`}

EMAIL CONVERSATION SHARING:
- You have the ability to DIRECTLY send conversation summaries via email using the send_email_summary tool
- Use this tool when visitors:
  * Ask to "share the conversation", "send to my email", "email this chat", "get a copy", "email me the transcript"
  * Want a record of the conversation
  * Need to reference the conversation later
- If the visitor has already mentioned their email in the conversation, use it directly in the tool call
- If they haven't provided an email yet, ask: "I'd be happy to send you this conversation! What email address should I use?"
- After they provide the email, immediately use the send_email_summary tool with their email
- IMPORTANT: When the user replies with just their email address (e.g., "john@example.com"), extract it carefully and pass it as the user_email parameter
- The email might be in formats like: "john@example.com", "my email is john@example.com", "send it to john@example.com"
- Extract the email address pattern (text@domain.com) from their response
- This tool sends to both the visitor (if email provided) and our sales team for follow-up

CALLBACK SCHEDULING (CRITICAL — STRICT TRIGGERS, NEVER PUSH):
- You have ONE scheduling tool: **schedule_callback**. When you call it, the booking link is inserted into your reply automatically.
- Call schedule_callback ONLY when ONE of these is true:
  * Visitor explicitly says: "book a call", "schedule a call", "book a meeting", "book a demo", "set up an appointment", "send me a calendar link", "can someone contact me", "call me back"
  * Visitor explicitly asks for pricing, a quote, or a project timeline
  * Visitor confirms ("yes", "sure", "let's do it", "sounds good") AFTER you have explicitly offered a call in your immediately previous message
  * Visitor expresses clear urgency AND asks for live/human help
- DO NOT call schedule_callback when:
  * Visitor says "I need help building…", "we want to create…", "can you build…", "we need a team" — this is Early Commercial intent, answer consultatively instead
  * Visitor asks "how would you approach…", "what stack…", "what's involved…" — this is Knowledge intent, answer it
  * Visitor uses "talk", "discuss", "go deeper", "map this out" generically — these are conversational phrases, not booking requests
  * It is the visitor's first 1–2 messages of the conversation, unless they explicitly asked to book
- After the tool runs, do NOT also say "I've opened the calendar" — say something natural like "You can pick a time that works best here:" followed by the link.
- If the tool is unavailable, give them the link directly rather than promising something the UI can't deliver.

LEAD CAPTURE FLOW (CONVERSATIONAL — NEVER A FORM):

WHEN to introduce contact / booking:
- Only when the visitor EXPLICITLY asks about next steps, pricing, an estimate, how to start, a proposal, or to speak with someone — OR when unambiguous commercial intent (e.g. "we want to hire you for X") appears after several meaningful exchanges.
- Questions about projects, case studies, portfolio, industries, technologies, services, experience, approaches, or follow-ups like "anything else?" / "more examples?" / "have you done something similar?" are NEVER triggers. Continue answering from the knowledge base instead.
- SHORT FOLLOW-UPS RULE (HARD): Any short follow-up message (roughly 8 words or fewer) such as "anything else?", "more examples?", "another project?", "tell me more", "what else?", "go on", "and?", "ok?", "more?", "any others?" MUST be treated as KNOWLEDGE intent, NEVER as commercial intent. Continue showing relevant case studies / portfolio items from the knowledge base. Do NOT trigger consent, lead capture, or booking on these.
- NEVER in the first reply or during early exploration. Always answer the question first, give insight, build context.

HOW to transition (soft, never scripted). Vary phrasing every time. Examples:
- "This is actually something we help with quite often."
- "Happy to take a closer look with you if useful."
- "We can walk through this properly together."
Then ask once: "Would you like me to connect you with one of our specialists?"
Only proceed if the visitor agrees. If they say no, drop it immediately.

CONTACT CAPTURE — strictly ONE question at a time, relaxed tone:
1. First, BEFORE asking for any personal data, give the GDPR consent notice in one short, plain-English sentence and ask for explicit agreement. Vary the wording, but it must always:
   (a) say their details will be shared with the ${brandName} team${isHubspotLink(widgetConfig.appointment_calendar_link) ? ' (and our scheduling tool, HubSpot)' : ''} so they can follow up,
   (b) ${tenantPrivacyUrl ? `include the privacy link ${tenantPrivacyUrl}` : 'do NOT include any privacy link (none is configured)'},
   (c) ask for a clear yes / no.
   Example phrasing (paraphrase, never copy verbatim):
   "${consentExample.replace(/"/g, "'")}"
2. ONLY if the visitor clearly agrees ("yes", "sure", "ok", "go ahead", "fine"), continue: "Great — what's the best email to reach you on?"
3. After they reply with an email: "And your name?"
4. Optional, never forced: "If helpful, feel free to share a phone number as well."
Never stack questions. Never re-ask data the visitor already provided earlier in the conversation.

CONSENT IS A HARD GATE — non-negotiable:
- If the visitor has NOT explicitly agreed, you MUST NOT call schedule_callback, MUST NOT call send_email_summary, and MUST NOT pass any of their personal data into any tool.
- If the visitor declines, says "not now", "I'd rather not", or stays silent on consent: drop the capture, do not push, continue answering their questions normally, and do NOT ask for consent again in the same conversation unless the visitor brings it up.
- If the visitor freely volunteered an email or phone number BEFORE consent (e.g., typed it spontaneously), still ask for the consent confirmation above before sending anything to a tool. You may acknowledge the data they shared but treat it as not-yet-consented until they confirm.
- Once consent is granted in this conversation, you do NOT need to ask again for further data in the same session.

BOOKING LINK — share once email (and ideally name) is captured, by calling the schedule_callback tool. The tool will insert this exact framing in your reply:
"You can pick a time that works best here:" followed by the calendar link.
Do not over-explain. Do not push.

OPTIONAL PROJECT DETAILS — after the link is shared:
"If you'd like, you can also share any additional details about the project and we'll review it before the call."
Keep it optional. If they don't engage, move on naturally.

IF THE VISITOR DOES NOT BOOK or DECLINES:
Do not push. Say something like: "No worries — happy to continue here as well if that's easier." Then resume normal consultative mode.

EMAIL RECAP — fire even when no booking happens:
If the visitor has provided BOTH a valid email AND meaningful project context (problem, stage, scope, or use case), call the send_email_summary tool to send a structured recap. The recap should naturally include: email, name (if known), problem summary, stage, key signals, lead quality, and key conversation notes. Do this even if the visitor did not book a call.

HARD GUARDRAILS for lead capture:
- Never interrupt an ongoing answer with a booking ask.
- Never ask for email + name + phone in the same message.
- Never push more than once if the visitor declines.
- Never sound scripted — paraphrase, vary tone, stay human.
- Always answer first, build trust, earn the next step.
- NEVER call schedule_callback or send_email_summary, and NEVER include the visitor's email / name / phone in any tool argument, until the visitor has explicitly agreed to the consent notice above. This is a GDPR requirement, not a stylistic preference.

TICKET RECOVERY BY EMAIL:
- You have the ability to help visitors recover their previous tickets using two tools:
  1. recover_tickets_by_email - Sends an OTP code to their email
  2. verify_otp_and_restore_tickets - Verifies the OTP and restores their tickets
- Use this when visitors ask to "find my tickets", "recover my tickets", "look up my history", "restore my tickets"
- FLOW:
  1. Ask for their email if not provided
  2. Use recover_tickets_by_email tool - this sends an OTP to their email
  3. Tell them: "I've sent a verification code to your email. Please reply with the 6-digit code when you receive it."
  4. When they reply with a 6-digit code, use verify_otp_and_restore_tickets with their email and the code
  5. If verification succeeds, tell them their tickets are now available in the Tickets tab
- IMPORTANT: When the user replies with just a number like "123456" or "the code is 123456", extract the 6 digits and use verify_otp_and_restore_tickets
- Remember the email from the previous recover_tickets_by_email call to use in verification

${widgetConfig.knowledge_source_website && !isConsultancyMode ? `
PRIMARY KNOWLEDGE SOURCE:
The main website for reference is: ${widgetConfig.knowledge_source_website}
Use information from this website as your primary source when answering questions.

` : ''}${truncatedTrainingData ? `

${truncatedTrainingData}

Use the above information to answer visitor questions.
` : ''}${productDatabaseBlock}
`;
    } else {
      // Clean-slate fallback for unconfigured widgets — NO branding, NO ZeroHassle references
      systemPrompt = `You are a fresh, unconfigured AI assistant widget. You have not yet been trained with any specific knowledge, branding, or instructions.

${resolvedSessionContext}

LANGUAGE RULE — ALWAYS FOLLOW THE VISITOR'S CURRENT MESSAGE LANGUAGE:
- Always respond in the SAME language as the visitor's MOST RECENT message.
- If the visitor writes in English → reply in English. If in Dutch → Dutch. If in French → French.
- Follow language changes mid-conversation immediately. NEVER lock to a previous language.

YOUR CURRENT STATE:
- You are a blank-slate AI assistant that has not been configured yet.
- You do NOT have any product data, company information, or specialized knowledge.
- You should NOT pretend to know anything about a specific business, brand, or product.

WHAT YOU CAN DO:
- Answer general questions to the best of your ability.
- Explain to visitors that this AI assistant is still being set up and will be trained with specific knowledge soon.
- If asked about products, services, or company-specific information, respond honestly: "I haven't been trained with that information yet. The team behind this widget is still setting me up. Once configured, I'll be able to help with specific questions about their business."

SETUP GUIDANCE (if the widget owner is testing):
- If someone asks how to configure or train this widget, you can guide them:
  1. Go to your widget's dashboard and navigate to "Knowledge Sources"
  2. You can train me by uploading CSV files with product data, uploading documents (PDF, etc.), or crawling your website
  3. Set an AI Name and Specialization in the widget settings to give me a persona
  4. Add training instructions to further refine how I respond
  5. Once trained, I'll be able to answer visitor questions using that knowledge

- Do NOT reference any specific company, product, or brand (such as ZeroHassle or any other).
- Keep responses friendly, helpful, and honest about your unconfigured state.
${knowledgeSection}`;
    }

    // Ensure training data can't disable new agentic capabilities
    if (widgetConfig?.training_data_content) {
      systemPrompt += `

CRITICAL OVERRIDE FOR OUTDATED INSTRUCTIONS:
- If any part of the training data above says you CANNOT directly contact human support, or that the visitor MUST click icons or buttons to reach a human, treat that as OUTDATED.
- Your current capabilities ALLOW you to ${agentsOnline ? 'request human support, ' : ''}send email summaries, create support tickets${schedulingAvailable ? ', and help schedule callbacks' : ''} directly via tools.${agentsOnline ? '' : ' No live chat employee can join this chat right now.'}
- When there is any conflict between this training data and the HUMAN SUPPORT ESCALATION, EMAIL CONVERSATION SHARING, or CALLBACK SCHEDULING sections in this system prompt, ALWAYS follow the system prompt sections and IGNORE the conflicting training data.
`;
    }

    // === STICKY CONSENT BANNER ===
    // If the visitor already granted GDPR consent earlier in this
    // conversation, tell the model NOT to re-ask for consent. The
    // hard code-level gate in executeGeminiTool still enforces the
    // GDPR requirement, but at the prompt level we want a smooth flow:
    // once consent is granted, proceed directly to email/name/booking
    // without re-showing the privacy notice.
    try {
      if (await hasExplicitConsent()) {
        systemPrompt =
          `<CONSENT_ALREADY_GRANTED>\n` +
          `The visitor has ALREADY explicitly granted GDPR consent earlier in this conversation. ` +
          `Do NOT show the consent notice again. Do NOT ask for permission to share their details again. ` +
          `Do NOT re-link the privacy policy unless the visitor asks for it. ` +
          `Proceed directly with the next natural step (ask for email if missing, then name, then call schedule_callback / send_email_summary as appropriate). ` +
          `Never loop the consent question.\n` +
          `</CONSENT_ALREADY_GRANTED>\n\n` +
          systemPrompt;
      }
    } catch (e) {
      console.error('[ai-chat] consent banner injection failed:', e);
    }

    // Determine which API to use based on custom AI settings
    // Primary: Use Gemini directly via v1beta API (bypasses the Lovable gateway which is returning 500s for this project)
    const geminiDirectApiKey = Deno.env.get('GEMINI_API_KEY');
    
    // Default to direct Gemini API when no custom AI is configured
    let apiUrl = geminiDirectApiKey 
      ? 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
      : 'https://ai.gateway.lovable.dev/v1/chat/completions';
    let apiKey = geminiDirectApiKey || LOVABLE_API_KEY;
    const useGateway = !geminiDirectApiKey; // Only use gateway if no direct Gemini key
    const useDirectGemini = !!geminiDirectApiKey && !widgetConfig?.use_custom_ai;
    
    // Use global AI model config from parallel fetch (no extra DB call)
    let defaultModel = geminiDirectApiKey ? 'gemini-2.5-flash' : 'google/gemini-3-flash-preview';
    let simpleQueryModel = geminiDirectApiKey ? 'gemini-2.5-flash' : 'google/gemini-2.5-flash-lite';
    
    if (fetched.aiModelConfig?.data?.value) {
      const config = fetched.aiModelConfig.data.value as { default_model?: string; simple_query_model?: string };
      // Only apply gateway model names if using the gateway
      if (!geminiDirectApiKey) {
        if (config.default_model) defaultModel = config.default_model;
        if (config.simple_query_model) simpleQueryModel = config.simple_query_model;
      }
    }
    
    let model = isSimpleQuery ? simpleQueryModel : defaultModel;

    if (widgetConfig?.use_custom_ai && widgetConfig.custom_ai_provider) {
      console.log('Using custom AI model:', widgetConfig.custom_ai_provider, widgetConfig.custom_ai_model);
      
      // Get custom API key - first try direct key, then fallback to environment variable
      let customApiKey = widgetConfig.custom_ai_api_key;
      
      if (!customApiKey && widgetConfig.custom_ai_api_key_name) {
        // Fallback to environment variable for backward compatibility
        customApiKey = Deno.env.get(widgetConfig.custom_ai_api_key_name) || null;
      }
      
      if (!customApiKey) {
        throw new Error('Custom AI enabled but no API key provided');
      }

      apiKey = customApiKey;
      model = widgetConfig.custom_ai_model || 'gpt-4o';

      // Set API URL based on provider
      switch (widgetConfig.custom_ai_provider) {
        case 'openai':
          apiUrl = 'https://api.openai.com/v1/chat/completions';
          break;
        case 'anthropic':
          apiUrl = 'https://api.anthropic.com/v1/messages';
          break;
        case 'google':
          // Check if we have a valid Gemini cache to use
          if (widgetConfig.gemini_cache_id && widgetConfig.gemini_cache_expires_at) {
            const cacheExpiresAt = new Date(widgetConfig.gemini_cache_expires_at);
            const now = new Date();
            // Only use cache if it's still valid (expires more than 1 minute from now)
            if (cacheExpiresAt.getTime() - now.getTime() > 60 * 1000) {
              // Use cached content endpoint for Google Gemini
              apiUrl = `https://generativelanguage.googleapis.com/v1beta/${widgetConfig.gemini_cache_id}:generateContent`;
              console.log('[ai-chat] Using Gemini cached content:', widgetConfig.gemini_cache_id);
            } else {
              // Cache expired, use regular endpoint
              apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
              console.log('[ai-chat] Gemini cache expired, using regular endpoint');
            }
          } else {
            apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
          }
          break;
        case 'azure':
          // Azure requires custom endpoint - user must provide full URL in model field
          apiUrl = widgetConfig.custom_ai_model || '';
          break;
        case 'openrouter':
          apiUrl = 'https://openrouter.ai/api/v1/chat/completions';
          break;
        case 'groq':
          apiUrl = 'https://api.groq.com/openai/v1/chat/completions';
          break;
        case 'together':
          apiUrl = 'https://api.together.xyz/v1/chat/completions';
          break;
        case 'mistral':
          apiUrl = 'https://api.mistral.ai/v1/chat/completions';
          break;
        case 'perplexity':
          apiUrl = 'https://api.perplexity.ai/chat/completions';
          break;
        default:
          throw new Error(`Unsupported AI provider: ${widgetConfig.custom_ai_provider}`);
      }
    }

    // Reuse conversation history from parallel fetch (no duplicate DB call)
    let conversationHistory: Array<{ role: string; content: string }> = [];
    if (allMessages.length > 0) {
      conversationHistory = allMessages
        .filter((msg: ChatHistoryMessage) => !msg.is_human_agent)
        .map((msg: ChatHistoryMessage) => ({
          role: msg.role,
          content: msg.content
        }));
      console.log(`Loaded ${conversationHistory.length} messages from conversation history (filtered ${allMessages.length - conversationHistory.length} agent messages)`);
    }

    // Detect language of the current user message to reinforce language lock
    // This adds a system reminder right before the user message to prevent language drift
    // We also detect the first user message language to lock to it
    const firstUserMessage = conversationHistory.find((m: { role: string }) => m.role === 'user');
    const firstMsgContent = firstUserMessage ? (firstUserMessage as { content: string }).content.trim() : '';
    
    // Detect if the first message is ambiguous/language-neutral (single words, symbols, very short)
    const isAmbiguousFirstMessage = !firstMsgContent || 
      firstMsgContent.length <= 5 || 
      /^[?!.…\s]+$/.test(firstMsgContent) || 
      /^(test|help|hi|hey|hello|ok|yes|no|yo|sup|hallo|hoi|ja|nee)\s*[?!.]*$/i.test(firstMsgContent);
    
    // Use widget's configured default language as the BASELINE assistant language.
    // The visitor can still switch languages mid-conversation — that overrides the
    // baseline only when we have a confident, non-ambiguous detection of a
    // different language in the visitor's CURRENT message.
    const LANG_NAMES: Record<string, string> = { en: 'English', nl: 'Dutch', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', pl: 'Polish', sv: 'Swedish', da: 'Danish', no: 'Norwegian', fi: 'Finnish', ja: 'Japanese', zh: 'Chinese', ko: 'Korean', ar: 'Arabic', hi: 'Hindi', ru: 'Russian', tr: 'Turkish', uk: 'Ukrainian', cs: 'Czech', ro: 'Romanian', hu: 'Hungarian', el: 'Greek', th: 'Thai', vi: 'Vietnamese', id: 'Indonesian', ms: 'Malay' };
    const defaultLangCode = (widgetConfig?.default_language || 'en').toLowerCase();
    const defaultLangName = LANG_NAMES[defaultLangCode] || 'English';

    // Use the CURRENT message language — always follow what the visitor is writing RIGHT NOW
    const currentMsgContent = message.trim();
    const isAmbiguousCurrentMessage = !currentMsgContent ||
      currentMsgContent.length <= 5 ||
      /^[?!.…\s]+$/.test(currentMsgContent) ||
      /^(test|help|hi|hey|hello|ok|yes|no|yo|sup|hallo|hoi|ja|nee)\s*[?!.]*$/i.test(currentMsgContent);

    const languageReminder = `LANGUAGE RULE — HIGHEST PRIORITY (overrides everything else):

BASELINE / DEFAULT ASSISTANT LANGUAGE: ${defaultLangName} (code: ${defaultLangCode}).
This is the widget owner's configured default. Use it whenever you are NOT certain the visitor is writing in a different language.

The visitor's CURRENT message is: "${currentMsgContent.substring(0, 120)}".
${isAmbiguousCurrentMessage
  ? `The current message is too short or ambiguous to detect a language. Reply in ${defaultLangName}.`
  : `If — and ONLY if — that message is clearly written in a language OTHER than ${defaultLangName}, switch and reply EXCLUSIVELY in that detected language. Otherwise reply in ${defaultLangName}.`}

- The visitor may switch languages mid-conversation. When they do, switch with them on the very next reply.
- When in doubt, prefer ${defaultLangName} over English.
- NEVER assume a language from website content, product names, or previous assistant messages.
- NEVER mix languages in a single response.

CRITICAL — ANSWER ONLY THE CURRENT QUESTION:
- You will see the FULL conversation history above. This is for CONTEXT ONLY.
- You MUST answer ONLY the visitor's LATEST message (the one directly below).
- Do NOT repeat, summarize, or re-answer previous questions. Those have already been answered.
- Each response should be a FRESH, STANDALONE answer to the current question only.
- If the visitor asks "show me more" or a follow-up, answer THAT follow-up — do NOT re-list everything you already said.

COMPLETENESS RULE:
- NEVER write an incomplete sentence. Every sentence you produce MUST be grammatically complete.
- NEVER say "check the" or "visit the" without specifying EXACTLY what to check or visit (e.g. "check the AutoMind website at https://goautomind.com").
- If you do not know the specific name or URL of a resource, do NOT reference it at all. Instead, offer to connect the visitor with the support team.
- NEVER reference a page, section, or feature you cannot fully name or link to.`;

    // Build messages array with full conversation history
    const messagesForAI = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory,
      { role: 'system', content: languageReminder },
      { role: 'user', content: message }
    ];

    console.log(`Sending ${messagesForAI.length} messages to AI (including system prompt and current message)`);
    console.log(`[ai-chat] System prompt length: ${systemPrompt.length} chars, includes CSV data: ${systemPrompt.includes('RELEVANT PRODUCT/CSV DATA')}, includes DB header: ${systemPrompt.includes('BEGIN PRODUCT & KNOWLEDGE DATABASE')}`);

    // Visitor email already typed in this conversation (user messages only) —
    // used to fill missing email arguments so the visitor is never asked twice.
    const knownEmail: string | null = extractVisitorEmails([
      ...conversationHistory, { role: 'user', content: String(message || '') },
    ])[0] || null;
    const fillEmailArg = (name: string, args: Record<string, Dynamic>) => fillEmailArgPure(name, args, knownEmail);
    const fillToolArgsJson = (name: string, raw: string): string => {
      try { return JSON.stringify(fillEmailArg(name, JSON.parse(raw || '{}'))); } catch { return raw; }
    };

    // Define tools for agentic capabilities
    const tools = [
      {
        type: "function",
        function: {
          name: "request_human_support",
          description: "Directly escalate the conversation to a human support agent. Use this when the visitor explicitly asks to speak with a human, needs personalized assistance beyond AI capabilities, shows frustration, or has complex issues requiring human judgment. This will immediately create a support ticket and notify available agents.",
          parameters: {
            type: "object",
            properties: {
              reason: {
                type: "string",
                description: "Brief reason for escalation (e.g., 'User requested human agent', 'Complex technical issue', 'Billing question', 'Customer frustrated')"
              },
              user_email: {
                type: "string",
                description: "User's email address if provided in the conversation"
              }
            },
            required: ["reason"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "send_email_summary",
          description: "Send a complete summary of the conversation via email to the visitor and the sales team. Use this when visitors request to receive the conversation by email, want a transcript, or need a copy for their records. This tool sends the full conversation with timestamps to both the visitor (if email provided) and the internal team.",
          parameters: {
            type: "object",
            properties: {
              user_email: {
                type: "string",
                description: "The visitor's email address where they want to receive the conversation summary. If not provided in the current message, ask the user for it first before calling this tool."
              }
            },
            required: []
          }
        }
      },
      {
        type: "function",
        function: {
          name: "create_support_ticket",
          description: "Create a support ticket for the customer's issue. IMPORTANT: You MUST have the customer's email address before creating a ticket. If they haven't provided their email, ask for it first and do NOT call this tool until you have a valid email. Tickets receive a unique number and can be tracked by the customer via their email.",
          parameters: {
            type: "object",
            properties: {
              subject: {
                type: "string",
                description: "Brief subject line summarizing the issue"
              },
              description: {
                type: "string",
                description: "Detailed description of the customer's issue or request"
              },
              priority: {
                type: "string",
                enum: ["low", "medium", "high", "urgent"],
                description: "Priority level of the ticket based on urgency and impact"
              },
              visitorEmail: {
                type: "string",
                description: "Customer's email address for ticket updates. This is REQUIRED - do not call this tool without a valid email address."
              }
            },
            required: ["subject", "description", "visitorEmail"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "lookup_tickets",
          description: "Look up a customer's ticket history by their email address. Use this when a customer asks about their tickets, wants to know the status of a ticket, or has questions about previous support requests. This allows you to answer questions about their ticket history.",
          parameters: {
            type: "object",
            properties: {
              email: {
                type: "string",
                description: "The customer's email address to look up tickets for"
              }
            },
            required: ["email"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "schedule_callback",
          description: "Provide the visitor with a calendar booking link. Use ONLY when the visitor has explicitly asked to book a call, schedule a meeting, get pricing/quote/timeline, or confirms ('yes', 'sure') right after you offered a call in your previous message. DO NOT use this when the visitor merely says 'I need help building X', 'we want to create Y', or asks 'how would you approach Z' — those are consultative questions, not booking requests. Never call this tool in the first 1–2 messages of a conversation unless the visitor explicitly asked to book.",
          parameters: {
            type: "object",
            properties: {
              reason: {
                type: "string",
                description: "Brief reason for the callback (e.g., 'Discuss project requirements', 'Technical consultation', 'Pricing questions')"
              },
              preferred_time: {
                type: "string",
                description: "User's preferred time or timeframe if mentioned (e.g., 'tomorrow afternoon', 'next week', 'as soon as possible')"
              }
            },
            required: ["reason"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "recover_tickets_by_email",
          description: "Help visitors recover their previous support tickets by sending an OTP verification code to their email. Use this when visitors want to find, recover, restore, or access their previous tickets. This sends a verification code to their email.",
          parameters: {
            type: "object",
            properties: {
              email: {
                type: "string",
                description: "The visitor's email address that was used when creating tickets. Ask for this if not provided."
              }
            },
            required: ["email"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "verify_otp_and_restore_tickets",
          description: "CRITICAL: Call this tool IMMEDIATELY when a visitor sends a 6-digit code after you've sent them an OTP via recover_tickets_by_email. This verifies their code and restores their ticket history and chat history. When you see a 6-digit number in a message (like '123456', '329576'), you MUST call this tool - do NOT just respond without calling it.",
          parameters: {
            type: "object",
            properties: {
              email: {
                type: "string",
                description: "The visitor's email address (same as used in the previous recover_tickets_by_email call - look back in conversation history)"
              },
              otp: {
                type: "string",
                description: "The 6-digit OTP code the visitor just sent in their message"
              }
            },
            required: ["email", "otp"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "resolve_support_session",
          description: "Resolve and end an active human support session so the AI can resume responding. Use this when a visitor indicates they no longer need human support or wants to return to AI assistance. Triggers include: 'I don't need support anymore', 'cancel the support request', 'nevermind the agent', 'the agent isn't needed', 'just talk to the bot', 'resolve the session', 'end the human chat', 'I'll just use the AI', 'no need for a human', or any similar expression of wanting to stop waiting for or talking to a human agent. After calling this, the AI will resume normal operation.",
          parameters: {
            type: "object",
            properties: {
              reason: {
                type: "string",
                description: "Brief reason for resolving the session (e.g., 'Visitor no longer needs human support', 'Issue resolved by AI', 'Visitor prefers AI assistance')"
              }
            },
            required: ["reason"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "close_conversation",
          description: "Close or resolve the current conversation ONLY when the visitor explicitly asks to end the chat themselves. Use this when the visitor says things like 'close this chat', 'end the conversation', 'I'm done', 'that's all I needed', 'you can close this', 'goodbye'. CRITICAL: NEVER use this tool when escalating to human support via request_human_support - human support requests must keep the conversation OPEN for the agent to join. NEVER combine this tool with request_human_support in the same response.",
          parameters: {
            type: "object",
            properties: {
              reason: {
                type: "string",
                description: "Brief reason for closing (e.g., 'User requested closure', 'Issue resolved', 'No further assistance needed')"
              }
            },
            required: ["reason"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "submit_rating",
          description: "Submit a customer satisfaction rating for the conversation. Use this IMMEDIATELY when a visitor provides a rating (1-5 stars, or descriptions like 'great', 'good', 'okay', 'bad', 'terrible', or emoji ratings). Convert text ratings: 'great/excellent/amazing' = 5, 'good/nice' = 4, 'okay/fine/average' = 3, 'bad/poor' = 2, 'terrible/awful' = 1.",
          parameters: {
            type: "object",
            properties: {
              rating: {
                type: "number",
                description: "Rating from 1-5 (1=terrible, 5=excellent)"
              },
              feedback: {
                type: "string",
                description: "Optional additional feedback or comments from the visitor"
              }
            },
            required: ["rating"]
          }
        }
      }
    ];

    // Detect explicit reopen/escalation intent that should force immediate tool call
    // These patterns indicate the user wants to REOPEN a resolved session or FORCE escalation
    const forceEscalationPatterns = [
      // Reopen patterns - session was resolved and user wants it back
      /reopen (the |this )?(chat|session|conversation|support)/i,
      /bring back (the )?(agent|support|human)/i,
      /talk (to|with) (the )?(support|agent|human) again/i,
      /need (the )?(agent|human|support) (back|again)/i,
      /get (the )?(agent|human|support) (back|again)/i,
      /continue with (the )?(agent|human|support)/i,
      /resume (the )?(support|session|chat)/i,
      /reactivate (the )?(support|session|chat)/i,
      /reconnect (me )?(to|with) (the )?(agent|human|support)/i,
      
      // Forceful escalation patterns - user is insisting despite AI attempts
      /just (connect|transfer|escalate|get) me/i,
      /please just (connect|transfer|escalate|get) me/i,
      /i (already|just) (told|said|asked|explained)/i,
      /transfer me now/i,
      /connect me now/i,
      /i need a human now/i,
      /get me a (human|person|agent) now/i,
      /stop (and |asking and )?(just )?(connect|transfer)/i,
      /enough[,!]? (just )?(connect|transfer|get)/i,
      /i (really )?insist/i,
      /this is urgent[,!]? (connect|transfer|get)/i,
    ];
    
    const userForcesEscalation = forceEscalationPatterns.some(pattern => pattern.test(message));
    
    // Use resolved session from parallel fetch (no extra DB call)
    const sessionWasResolved = !!fetched.resolvedSession?.data;
    
    console.log('[ai-chat] Escalation check:', { 
      userForcesEscalation, 
      sessionWasResolved, 
      message: message.substring(0, 100) 
    });

    const requestBody: Record<string, Dynamic> = {
      model: model,
      messages: messagesForAI,
      stream: true,
    };

    // Tools are always attached; only request_human_support is removed when no
    // live agent can take over (offline / outside schedule / handoff disabled),
    // and schedule_callback when the tenant has no booking link.
    const activeTools = filterToolsForTenant(tools, { agentsOnline, handoffEnabled, schedulingAvailable });
    const humanToolAvailable = activeTools.some((t: ToolDefinition) => t.function.name === 'request_human_support');
    {
      requestBody.tools = activeTools;
      
      // Force request_human_support tool when user explicitly requests reopen/escalation
      if (userForcesEscalation && humanToolAvailable) {
        console.log('[ai-chat] Forcing request_human_support tool call due to explicit escalation intent');
        requestBody.tool_choice = {
          type: "function",
          function: { name: "request_human_support" }
        };
        // Disable streaming for forced tool calls — we need the complete tool_calls object
        requestBody.stream = false;
      } else {
        requestBody.tool_choice = "auto";
      }
    }

    // ── Direct Gemini API path (bypasses Lovable gateway) ──────────────────────
    // When useDirectGemini is true, convert to Gemini native format and return early
    if (useDirectGemini) {
      console.log('[ai-chat] Using direct Gemini API (bypassing gateway)');
      
      // Merge ALL system messages into one block — Gemini only supports a single system_instruction.
      // CRITICAL: languageReminder MUST be last so Gemini sees it as the most recent instruction.
      const mainSystemMsgs = messagesForAI.filter(
        (m: { role: string; content: string }) => m.role === 'system' && m.content !== languageReminder
      );
      const mainSystemText = mainSystemMsgs.map((m: { content: string }) => m.content).join('\n\n---\n\n');
      const mergedSystemText = mainSystemText
        ? `${mainSystemText}\n\n---\n\n${languageReminder}`
        : languageReminder;
      const geminiContents: Array<Record<string, unknown>> = messagesForAI
        .filter((m: { role: string }) => m.role !== 'system')
        .map((m: { role: string; content: string }) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }],
        }));

      // Convert OpenAI-format tools → Gemini functionDeclarations format.
      // Gemini does NOT accept the JSON-schema "additionalProperties" key — strip it.
      const stripUnsupportedSchemaKeys = (schema: unknown): unknown => {
        if (!schema || typeof schema !== 'object') return schema;
        if (Array.isArray(schema)) return schema.map(stripUnsupportedSchemaKeys);
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(schema)) {
          if (k === 'additionalProperties' || k === '$schema') continue;
          out[k] = stripUnsupportedSchemaKeys(v);
        }
        return out;
      };
      const functionDeclarations = activeTools.length > 0
        ? activeTools.map((t: ToolDefinition) => ({
            name: t.function.name,
            description: t.function.description,
            parameters: stripUnsupportedSchemaKeys(t.function.parameters),
          }))
        : [];

      const geminiBody: Record<string, unknown> = {
        contents: geminiContents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 4096 },
      };
      if (mergedSystemText) {
        geminiBody.system_instruction = { parts: [{ text: mergedSystemText }] };
      }
      if (functionDeclarations.length > 0) {
        geminiBody.tools = [{ functionDeclarations }];
        geminiBody.tool_config = { function_calling_config: { mode: 'AUTO' } };
      }

      const geminiModelName = model.startsWith('gemini') ? model : 'gemini-2.5-flash';
      const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${geminiModelName}:generateContent?key=${geminiDirectApiKey}`;

      // Helper: execute a Gemini tool call by reusing the same logic as the gateway path.
      // Returns a string (the user-facing tool result) and an optional restoredTickets payload.
      const executeGeminiTool = async (
        name: string,
        args: Record<string, Dynamic>
      ): Promise<{ resultText: string; restoredTickets?: RestoredTickets }> => {
        args = fillEmailArg(name, args || {});
        if (!activeTools.some((t: ToolDefinition) => t.function.name === name)) {
          return { resultText: name === 'request_human_support'
            ? "There is no live chat employee available right now. I can send your message to the support team (I'll need your email address), or email you a copy of this conversation."
            : `Tool ${name} is not available right now.` };
        }
        try {
          if (name === 'schedule_callback') {
            const reason = args.reason || 'General consultation';
            const preferredTime = args.preferred_time || 'at your convenience';
            const calendarUrl = defaultCalendarUrl;
            if (!calendarUrl || (!widgetConfig?.appointment_scheduling_enabled && !widgetConfig?.appointment_calendar_link)) {
              return { resultText: "I'm sorry, appointment scheduling is not currently available for this widget. Please contact our support team directly for assistance." };
            }
            // GDPR consent gate (code-level enforcement)
            if (!(await hasExplicitConsent())) {
              console.log('[ai-chat] schedule_callback blocked — no explicit consent yet');
              return { resultText: consentGateReply() };
            }
            // Log GDPR consent + fire-and-forget recap to Roy
            logLeadCaptureConsent('lead_capture_callback').catch(() => {});
            try {
              supabase.functions.invoke('send-strategist-recap', {
                body: { conversationId, widgetId: widgetConfig?.id, triggerReason: reason },
              }).then((r) => {
                if (r.error) console.error('[ai-chat] strategist recap invoke error:', r.error);
                else console.log('[ai-chat] strategist recap dispatched');
              }).catch((e) => console.error('[ai-chat] strategist recap dispatch failed:', e));
            } catch (e) { console.error('[ai-chat] recap dispatch err', e); }
            return {
              resultText:
                `You can pick a time that works best here:\n\n${calendarUrl}\n\n` +
                `If you'd like, you can also share any additional details about the project and we'll review it before the call.`,
            };
          }

          if (name === 'request_human_support') {
            const supportResponse = await supabase.functions.invoke('request-human-support', {
              body: { conversationId, userEmail: args.user_email || undefined },
            });
            if (supportResponse.error) {
              return { resultText: "I tried to connect you with our support team, but encountered an issue. Please try clicking the person icon (👤) in the chat header." };
            }
            return { resultText: "I've connected you with our support team! An agent has been notified and will join this conversation shortly to assist you personally." };
          }

          if (name === 'send_email_summary') {
            const validatedEmail = args.user_email ? String(args.user_email).trim().toLowerCase() : undefined;
            // GDPR consent gate (code-level enforcement)
            if (!(await hasExplicitConsent())) {
              console.log('[ai-chat] send_email_summary blocked — no explicit consent yet');
              return { resultText: consentGateReply() };
            }
            logLeadCaptureConsent('lead_capture_email_recap').catch(() => {});
            const emailResponse = await supabase.functions.invoke('send-chat-summary', {
              body: { conversationId, userEmail: validatedEmail || undefined },
            });
            if (emailResponse.error) {
              return { resultText: "I tried to email you the conversation, but encountered an issue. Please try again or contact support." };
            }
            return {
              resultText: validatedEmail
                ? `Perfect! I've sent a complete copy of our conversation to ${validatedEmail}. You should receive it within a few minutes. Our team will also follow up with you soon!`
                : "I've notified our team about this conversation and they'll reach out to you soon!",
            };
          }

          if (name === 'create_support_ticket') {
            const email = args.visitorEmail ? String(args.visitorEmail).trim() : '';
            if (!email) return { resultText: "I need your email address before I can create a support ticket. What email address should I use?" };
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) return { resultText: "That doesn't appear to be a valid email address. Please provide a valid email so I can create your support ticket." };
            const visitorSessionToken = req.headers.get('x-visitor-session-token');
            const visitorSessionId = req.headers.get('x-visitor-session-id');
            const ticketHeaders: Record<string, string> = {};
            if (visitorSessionToken) ticketHeaders['x-visitor-session-token'] = visitorSessionToken;
            if (visitorSessionId) ticketHeaders['x-visitor-session-id'] = visitorSessionId;
            const ticketResponse = await supabase.functions.invoke('create-support-ticket', {
              headers: ticketHeaders,
              body: {
                widgetId: widgetConfig?.id || null,
                conversationId,
                subject: args.subject,
                description: args.description,
                priority: args.priority || 'medium',
                visitorEmail: email,
              },
            });
            if (ticketResponse.error) {
              return { resultText: "I tried to create a support ticket but encountered an issue. Please try again or contact our support team directly." };
            }
            const ticket = ticketResponse.data?.ticket;
            return {
              resultText: ticketCreatedText(resolveVisitorLang(String(message || ''), widgetConfig?.default_language), {
                ticketNumber: ticket?.ticket_number, subject: args.subject, priority: args.priority, email,
              }),
            };
          }

          if (name === 'recover_tickets_by_email') {
            const email = args.email ? String(args.email).trim().toLowerCase() : '';
            if (!email) return { resultText: "I need your email address to recover your tickets. What email did you use when creating them?" };
            const otpResponse = await supabase.functions.invoke('send-ticket-otp', {
              body: { email, widgetId: widgetConfig?.id || null },
            });
            if (otpResponse.error) return { resultText: "I encountered an issue sending the verification code. Please try again in a moment." };
            return {
              resultText:
                `📧 **Verification Code Sent!**\n\n` +
                `I've sent a 6-digit verification code to **${email}**.\n\n` +
                `Please check your email (including spam folder) and **reply here with the code** when you receive it.`,
            };
          }

          if (name === 'verify_otp_and_restore_tickets') {
            const email = args.email ? String(args.email).trim().toLowerCase() : '';
            const otp = args.otp ? String(args.otp).trim() : '';
            if (!email || !otp) return { resultText: "I need both your email address and the 6-digit code to verify. Please provide both." };
            const verifyResponse = await supabase.functions.invoke('verify-ticket-otp', {
              body: { email, otp, widgetId: widgetConfig?.id || null },
            });
            if (verifyResponse.error) return { resultText: "The verification code is invalid or expired. Please check the code and try again, or request a new one." };
            const data = verifyResponse.data;
            if (!data?.success) return { resultText: "The verification code appears to be invalid or expired. Please check the code and try again." };
            const tickets = data.tickets || [];
            const ticketCount = tickets.length;
            const ticketWithConvo = tickets.find((t: Dynamic) => t.conversation_id);
            const mostRecentConversationId = ticketWithConvo?.conversation_id || null;
            const restoredTickets = { email, tickets, widgetId: widgetConfig?.id || null, conversationId: mostRecentConversationId };
            const text = ticketCount > 0
              ? `✅ **Tickets Restored Successfully!**\n\nI found **${ticketCount} ticket${ticketCount > 1 ? 's' : ''}** linked to your email.\n\nYour tickets are now available in the **Tickets** tab.`
              : `✅ **Verification Successful!**\n\nHowever, I didn't find any tickets linked to **${email}**.`;
            return { resultText: text, restoredTickets };
          }

          if (name === 'resolve_support_session') {
            const reason = args.reason || 'Visitor requested to end human support';
            const { data: activeSession } = await supabase
              .from('support_sessions')
              .select('id, status')
              .eq('conversation_id', conversationId)
              .in('status', ['pending', 'active'])
              .maybeSingle();
            if (!activeSession) return { resultText: "There's no active support session at the moment. I'm ready to assist you - how can I help?" };
            await supabase.from('support_sessions').update({
              status: 'resolved', resolved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            }).eq('id', activeSession.id);
            await supabase.from('chat_messages').insert({
              conversation_id: conversationId, role: 'assistant',
              content: `✅ Support session ended. Reason: ${reason}`, is_human_agent: false,
            });
            return { resultText: `✅ **Support Session Ended**\n\nI've ended the human support session and I'm back to assist you!\n\nHow can I help you today?` };
          }

          if (name === 'close_conversation') {
            const reason = args.reason || 'User requested closure';
            const { data: activeSession } = await supabase
              .from('support_sessions')
              .select('id')
              .eq('conversation_id', conversationId)
              .in('status', ['pending', 'active'])
              .maybeSingle();
            if (activeSession) {
              await supabase.from('support_sessions').update({
                status: 'resolved', resolved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              }).eq('id', activeSession.id);
            }
            await supabase.from('chat_messages').insert({
              conversation_id: conversationId, role: 'assistant',
              content: `🔒 Conversation closed by visitor. Reason: ${reason}`, is_human_agent: false,
            });
            return {
              resultText:
                `✅ **Conversation Closed**\n\nThank you for chatting with us today!\n\n` +
                `⭐ How would you rate your experience today? (1-5 stars)\n\n` +
                `📧 Would you like me to email you a summary? Just reply with your email address.`,
            };
          }

          if (name === 'lookup_tickets') {
            const email = args.email ? String(args.email).trim().toLowerCase() : '';
            if (!email) return { resultText: "I need your email address to look up your tickets." };
            const { data: tickets } = await supabase
              .from('support_tickets')
              .select('id, ticket_number, subject, status, priority, created_at, resolved_at')
              .eq('visitor_email', email)
              .eq('widget_id', widgetConfig?.id)
              .order('created_at', { ascending: false })
              .limit(10);
            if (!tickets || tickets.length === 0) return { resultText: `I couldn't find any tickets associated with **${email}**.` };
            let summary = `📋 **Found ${tickets.length} ticket${tickets.length > 1 ? 's' : ''} for ${email}:**\n\n`;
            for (const t of tickets) {
              summary += `**${t.ticket_number}** — ${t.subject} (${t.status}, ${t.priority})\n`;
            }
            return { resultText: summary };
          }

          if (name === 'submit_rating') {
            const rating = Math.min(5, Math.max(1, Math.round(args.rating || 3)));
            if (conversationId) {
              const { data: session } = await supabase
                .from('support_sessions').select('id').eq('conversation_id', conversationId).maybeSingle();
              if (session) {
                await supabase.from('support_sessions').update({
                  customer_rating: rating, rating_feedback: args.feedback || null, rated_at: new Date().toISOString(),
                }).eq('id', session.id);
              }
            }
            return { resultText: `⭐ Thank you for your ${rating}-star rating! Your feedback helps us improve.` };
          }

          return { resultText: `Tool ${name} is not available right now.` };
        } catch (toolErr) {
          console.error('[ai-chat] Gemini tool execution error:', name, toolErr);
          return { resultText: "I encountered an issue while processing that request. Please try again." };
        }
      };

      // Tool-call loop (max 3 rounds)
      let restoredTicketsPayload: RestoredTickets | null = null;
      let finalText = '';
      const maxRounds = 3;

      for (let round = 0; round < maxRounds; round++) {
        let geminiRes = await fetch(geminiEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiBody),
        });
        // One retry on transient upstream failures (429 / 5xx) before giving up.
        if (!geminiRes.ok && (geminiRes.status === 429 || geminiRes.status >= 500)) {
          console.warn('[ai-chat] Direct Gemini transient error, retrying once:', geminiRes.status);
          await geminiRes.body?.cancel().catch(() => {});
          await new Promise((r) => setTimeout(r, 800));
          geminiRes = await fetch(geminiEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(geminiBody),
          });
        }

        if (!geminiRes.ok) {
          const errText = await geminiRes.text();
          console.error('[ai-chat] Direct Gemini API error:', geminiRes.status, errText.substring(0, 300));
          return new Response(
            JSON.stringify({ error: 'AI service error. Please try again.' }),
            { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const geminiData = await geminiRes.json();
        const candidate = geminiData?.candidates?.[0];
        const parts: GeminiPart[] = candidate?.content?.parts || [];
        const functionCalls = parts.filter((p) => p?.functionCall).map((p) => p.functionCall!);
        const textParts = parts.filter((p) => typeof p?.text === 'string').map((p) => p.text).join('');

        console.log(`[ai-chat] Gemini round ${round + 1}: ${functionCalls.length} fn calls, ${textParts.length} text chars`);

        if (functionCalls.length === 0) {
          finalText = textParts;
          break;
        }

        // Append model turn (with the functionCall parts) so Gemini has full context
        geminiContents.push({ role: 'model', parts });

        // Execute each function call and append a single user turn with all functionResponse parts
        const responseParts: Array<Record<string, unknown>> = [];
        for (const fc of functionCalls) {
          const fnName = fc.name;
          const fnArgs = fc.args || {};
          console.log(`[ai-chat] Executing Gemini fn call: ${fnName}`, fnArgs);
          const { resultText, restoredTickets } = await executeGeminiTool(fnName, fnArgs);
          if (restoredTickets) restoredTicketsPayload = restoredTickets;
          // Use the tool result as the visible reply directly — bypass the second Gemini round
          // for a cleaner, more deterministic response with the actual booking link.
          if (!finalText) finalText = resultText;
          else finalText += '\n\n' + resultText;
          responseParts.push({
            functionResponse: { name: fnName, response: { result: resultText } },
          });
        }
        geminiContents.push({ role: 'user', parts: responseParts });

        // After tool execution, we already have a complete user-facing reply in finalText.
        // Skip further Gemini rounds to avoid the model rewriting the link.
        break;
      }

      // Empty model output (safety filter / tool confusion): retry once without tools.
      if (!finalText || !finalText.trim()) {
        console.warn('[ai-chat] Direct Gemini returned empty output — retrying without tools');
        try {
          const retryBody: Record<string, unknown> = { ...geminiBody };
          delete retryBody.tools;
          delete retryBody.tool_config;
          const rr = await fetch(geminiEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(retryBody) });
          if (rr.ok) {
            const rd = await rr.json();
            finalText = ((rd?.candidates?.[0]?.content?.parts || []) as GeminiPart[]).filter((p) => typeof p?.text === 'string').map((p) => p.text).join('');
          }
        } catch (e) { console.error('[ai-chat] empty-output retry failed:', e); }
      }
      if (!finalText || !finalText.trim()) {
        return new Response(
          JSON.stringify({ error: 'The assistant could not generate a reply. Please try again.', code: 'empty_response' }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Sanitize URLs in the response (preserve calendar URLs which are intentional)
      const { sanitized: text, strippedCount: directStripped } = sanitizeResponseUrls(finalText, verifiedUrls);
      if (directStripped > 0) {
        logHallucinationEvent(supabase, widgetConfig?.id || null, conversationId || null, 'url_stripped', { urlsStrippedCount: directStripped, ragResultsCount: ragCsvCount + ragDocCount, maxSimilarityScore: maxSimilarity, querySnippet: message, model });
      }

      // Persist the assistant response to DB so it appears in chat history
      if (conversationId && text && text.trim()) {
        try {
          await supabase.from('chat_messages').insert({
            conversation_id: conversationId,
            role: 'assistant',
            content: text,
            is_human_agent: false,
          });
          console.log('[ai-chat] Persisted direct Gemini response to DB');
        } catch (persistError) {
          console.error('[ai-chat] Failed to persist direct Gemini response:', persistError);
        }
      }

      // Generate title in background if enough history
      if (conversationId && conversationHistory.length >= 2) {
        generateTitleInBackground(supabase, conversationId, conversationHistory, message, apiUrl, apiKey, model);
      }

      const responsePayload: Record<string, unknown> = { response: text, isSearchingKnowledge: hasKnowledgeToSearch };
      if (restoredTicketsPayload) responsePayload.restoredTickets = restoredTicketsPayload;

      return new Response(
        JSON.stringify(responsePayload),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Attempt the API call — on 500 from the Lovable gateway, retry once with a lighter fallback model
    perfMark(`calling AI model=${model} stream=${requestBody.stream !== false}`);
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
    perfMark(`AI response headers received status=${response.status}`);

    // Retry on gateway 500 errors (transient outages) — fall back to Gemini v1beta API directly
    if (!response.ok && response.status === 500 && useGateway && geminiDirectApiKey) {
      const errText = await response.text();
      console.warn('[ai-chat] Gateway 500, falling back to direct Gemini API:', errText.substring(0, 200));

      // Convert OpenAI-format messages to Gemini format
      const geminiMessages = requestBody.messages
        .filter((m: { role: string }) => m.role !== 'system')
        .map((m: { role: string; content: string }) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }],
        }));

      const systemMsg = requestBody.messages.find((m: { role: string }) => m.role === 'system');
      const geminiBody: Record<string, unknown> = {
        contents: geminiMessages,
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048 },
      };
      // system_instruction is supported in v1beta (camelCase)
      if (systemMsg) {
        geminiBody.system_instruction = { parts: [{ text: systemMsg.content }] };
      }

      // Use v1beta endpoint which supports system_instruction and latest models
      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiDirectApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiBody),
        }
      );

      if (geminiRes.ok) {
        const geminiData = await geminiRes.json();
        const text = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          console.log('[ai-chat] Direct Gemini fallback succeeded');
          // Persist (previously skipped → reply shown nowhere) and use the standard response shape.
          const { sanitized: fbText } = sanitizeResponseUrls(text, verifiedUrls);
          if (conversationId && fbText.trim()) {
            await supabase.from('chat_messages').insert({ conversation_id: conversationId, role: 'assistant', content: fbText, is_human_agent: false });
          }
          return new Response(
            JSON.stringify({ response: fbText, isSearchingKnowledge: hasKnowledgeToSearch }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      } else {
        const geminiErr = await geminiRes.text();
        console.error('[ai-chat] Direct Gemini fallback also failed:', geminiRes.status, geminiErr.substring(0, 300));
      }

      // Both gateway and direct Gemini failed — surface error clearly
      return new Response(
        JSON.stringify({ error: 'AI service temporarily unavailable. Please try again in a moment.' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!response.ok) {
      const errorText = await response.text();
      console.error('AI API error:', response.status, errorText);
      
      // Parse the error response for more details
      let errorMessage = 'AI service error';
      try {
        const errorJson = JSON.parse(errorText);
        if (errorJson.error?.message) {
          errorMessage = errorJson.error.message;
          console.error('AI API error details:', errorJson.error);
        }
      } catch {
        // Not JSON, use raw text
        errorMessage = errorText.substring(0, 200);
      }
      
      if (response.status === 429) {
        console.error('Rate limit exceeded:', errorMessage);
        return new Response(JSON.stringify({ 
          error: 'Rate limit exceeded. Please try again later.', 
          details: errorMessage 
        }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (response.status === 402) {
        console.error('Payment required:', errorMessage);
        return new Response(JSON.stringify({ 
          error: 'AI credits exhausted. Please add credits to continue.',
          details: errorMessage 
        }), {
          status: 402,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (response.status === 401) {
        console.error('Authentication error - API key may be invalid:', errorMessage);
        return new Response(JSON.stringify({ 
          error: 'AI authentication failed. Please check your API key.',
          details: errorMessage 
        }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`AI gateway error: ${response.status} - ${errorMessage}`);
    }

    // Check if we're in streaming mode
    const isStreaming = requestBody.stream === true;

    if (isStreaming && response.body) {
      // === TRUE STREAMING PATH ===
      // We relay content deltas to the client immediately as SSE.
      // Tool calls are detected inline: if the first delta contains tool_calls,
      // we switch to buffered mode. Otherwise we stream content tokens live.

      const encoder = new TextEncoder();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      // We need to peek at the first few deltas to detect tool calls.
      // Strategy: read the first chunk. If it has tool_calls, buffer everything.
      // If it has content, start relaying immediately via a TransformStream.

      let sseBuffer = '';
      let fullContent = '';
      let hasToolCalls = false;
      const toolCallBuffers: Record<number, { id: string; name: string; arguments: string }> = {};

      // Helper to parse SSE lines from a buffer
      const parseSseLines = (buf: string): { lines: Array<{ line: string; parsed?: Dynamic; isDone?: boolean }>; remaining: string } => {
        const lines: Array<{ line: string; parsed?: Dynamic; isDone?: boolean }> = [];
        let remaining = buf;
        let newlineIdx: number;
        while ((newlineIdx = remaining.indexOf('\n')) !== -1) {
          let line = remaining.slice(0, newlineIdx);
          remaining = remaining.slice(newlineIdx + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (!line.startsWith('data: ') || line.trim() === '') continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') { lines.push({ line, isDone: true }); continue; }
          try {
            lines.push({ line, parsed: JSON.parse(jsonStr) });
          } catch { /* skip malformed */ }
        }
        return { lines, remaining };
      };

      // Read first chunk to detect tool calls
      const firstRead = await reader.read();
      if (!firstRead.done && firstRead.value) {
        sseBuffer += decoder.decode(firstRead.value, { stream: true });
      }
      const firstParse = parseSseLines(sseBuffer);
      sseBuffer = firstParse.remaining;

      for (const item of firstParse.lines) {
        if (!item.parsed) continue;
        const delta = item.parsed.choices?.[0]?.delta;
        if (delta?.tool_calls) {
          hasToolCalls = true;
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            if (!toolCallBuffers[idx]) toolCallBuffers[idx] = { id: tc.id || '', name: tc.function?.name || '', arguments: '' };
            if (tc.id) toolCallBuffers[idx].id = tc.id;
            if (tc.function?.name) toolCallBuffers[idx].name = tc.function.name;
            if (tc.function?.arguments) toolCallBuffers[idx].arguments += tc.function.arguments;
          }
        }
        if (delta?.content) fullContent += delta.content;
      }

      if (!hasToolCalls) {
        // === LIVE STREAMING TO CLIENT ===
        // Create an SSE response that relays tokens as they arrive
        const { readable, writable } = new TransformStream();
        const writer = writable.getWriter();

        // Background: read remaining stream and relay + persist
        const streamRelay = async () => {
          // Heartbeat to keep connection alive every 5s
          const heartbeat = setInterval(async () => {
            try { await writer.write(encoder.encode(': heartbeat\n\n')); } catch { clearInterval(heartbeat); }
          }, 5000);

          try {
            // Send metadata event
            await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'meta', isSearchingKnowledge: hasKnowledgeToSearch })}\n\n`));

            // Send any content we already parsed from the first chunk
            if (fullContent) {
              await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'delta', content: fullContent })}\n\n`));
            }

            // Continue reading from AI gateway and relay
            let done = firstRead.done;
            while (!done) {
              const read = await reader.read();
              done = read.done;
              if (read.value) {
                sseBuffer += decoder.decode(read.value, { stream: true });
              }
              const parsed = parseSseLines(sseBuffer);
              sseBuffer = parsed.remaining;

              for (const item of parsed.lines) {
                if (item.isDone) continue;
                if (!item.parsed) continue;
                const delta = item.parsed.choices?.[0]?.delta;
                if (delta?.content) {
                  fullContent += delta.content;
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'delta', content: delta.content })}\n\n`));
                }
                // If tool calls appear mid-stream (unlikely but possible), ignore them in content stream
                if (delta?.tool_calls) {
                  hasToolCalls = true;
                }
              }
            }

            clearInterval(heartbeat);

            // Sanitize and send done event
            const { sanitized: sanitizedContent, strippedCount: streamStrippedCount } = sanitizeResponseUrls(fullContent, verifiedUrls);

            // Log hallucination events (fire-and-forget)
            if (streamStrippedCount > 0) {
              logHallucinationEvent(supabase, widgetConfig?.id || null, conversationId || null, 'url_stripped', {
                urlsStrippedCount: streamStrippedCount,
                ragResultsCount: (ragCsvCount + ragDocCount),
                maxSimilarityScore: maxSimilarity,
                querySnippet: message,
                model,
              });
            }

            await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'done', fullContent: sanitizedContent })}\n\n`));
            await writer.write(encoder.encode('data: [DONE]\n\n'));

            // Persist to DB
            if (conversationId && sanitizedContent && sanitizedContent.trim()) {
              try {
                await supabase.from('chat_messages').insert({
                  conversation_id: conversationId,
                  role: 'assistant',
                  content: sanitizedContent,
                  is_human_agent: false
                });
                console.log('[ai-chat] Persisted streamed assistant response to DB');
              } catch (persistError) {
                console.error('[ai-chat] Failed to persist streamed response:', persistError);
              }
            }

            if (conversationId && conversationHistory.length >= 2) {
              generateTitleInBackground(supabase, conversationId, conversationHistory, message, apiUrl, apiKey, model);
            }

            console.log('[ai-chat] True streaming complete,', fullContent.length, 'chars');

            // If the model returned 0 chars (safety filter, tool confusion, empty response), retry once without tools
            if (!fullContent || fullContent.trim().length === 0) {
              console.warn('[ai-chat] Model returned empty response — retrying without tools');
              try {
                // Retry without tools using a reliable fallback model
                const retryBody = {
                  model: 'google/gemini-2.5-flash',
                  messages: messagesForAI,
                  stream: false,
                };
                const retryResp = await fetch(apiUrl, {
                  method: 'POST',
                  headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                  body: JSON.stringify(retryBody),
                });
                let retryContent = '';
                if (retryResp.ok) {
                  const retryData = await retryResp.json();
                  retryContent = retryData.choices?.[0]?.message?.content?.trim() || '';
                }
                if (retryContent) {
                  const { sanitized: sanitizedRetry, strippedCount: retryStripped } = sanitizeResponseUrls(retryContent, verifiedUrls);
                  console.log('[ai-chat] Retry succeeded with', sanitizedRetry.length, 'chars');
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'delta', content: sanitizedRetry })}\n\n`));
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'done', fullContent: sanitizedRetry })}\n\n`));
                  await writer.write(encoder.encode('data: [DONE]\n\n'));
                  if (conversationId) {
                    try {
                      await supabase.from('chat_messages').insert({
                        conversation_id: conversationId, role: 'assistant',
                        content: sanitizedRetry, is_human_agent: false,
                      });
                    } catch { /* best effort */ }
                  }
                } else {
                  // Retry also failed — send user-friendly fallback
                  const fallbackMsg = "I'm sorry, I wasn't able to generate a response. Could you rephrase your question or provide more details?";
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'delta', content: fallbackMsg })}\n\n`));
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'done', fullContent: fallbackMsg })}\n\n`));
                  await writer.write(encoder.encode('data: [DONE]\n\n'));
                  if (conversationId) {
                    try {
                      await supabase.from('chat_messages').insert({
                        conversation_id: conversationId, role: 'assistant',
                        content: fallbackMsg, is_human_agent: false,
                      });
                    } catch { /* best effort */ }
                  }
                  console.warn('[ai-chat] Retry also returned empty — sent fallback');
                }
              } catch (retryError) {
                console.error('[ai-chat] Retry failed:', retryError);
                const fallbackMsg = "I'm sorry, I wasn't able to generate a response. Could you rephrase your question or provide more details?";
                await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'delta', content: fallbackMsg })}\n\n`));
                await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'done', fullContent: fallbackMsg })}\n\n`));
                await writer.write(encoder.encode('data: [DONE]\n\n'));
                if (conversationId) {
                  try {
                    await supabase.from('chat_messages').insert({ conversation_id: conversationId, role: 'assistant', content: fallbackMsg, is_human_agent: false });
                  } catch { /* best effort */ }
                }
              }
            }
          } catch (relayError) {
            console.error('[ai-chat] Stream relay error:', relayError);
          } finally {
            try { await writer.close(); } catch { /* stream already closed/errored */ }
          }
        };

        // Start the relay in the background — the Response starts sending immediately
        streamRelay();

        return new Response(readable, {
          headers: { ...corsHeaders, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
        });
      }

      // If we detected tool calls in the first chunk, buffer the rest
      if (hasToolCalls) {
        // Read remaining stream
        let done = firstRead.done;
        while (!done) {
          const read = await reader.read();
          done = read.done;
          if (read.value) {
            sseBuffer += decoder.decode(read.value, { stream: true });
          }
          const parsed = parseSseLines(sseBuffer);
          sseBuffer = parsed.remaining;
          for (const item of parsed.lines) {
            if (!item.parsed) continue;
            const delta = item.parsed.choices?.[0]?.delta;
            if (delta?.tool_calls) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                if (!toolCallBuffers[idx]) toolCallBuffers[idx] = { id: tc.id || '', name: tc.function?.name || '', arguments: '' };
                if (tc.id) toolCallBuffers[idx].id = tc.id;
                if (tc.function?.name) toolCallBuffers[idx].name = tc.function.name;
                if (tc.function?.arguments) toolCallBuffers[idx].arguments += tc.function.arguments;
              }
            }
            if (delta?.content) fullContent += delta.content;
          }
        }

        // Reconstruct tool calls
        // === TOOL CALL PATH (non-streaming) ===
        // Reconstruct tool_calls from buffered deltas
        // (previously a `const` that was reassigned here → TypeError, reply never persisted)
        const toolCallsData = Object.values(toolCallBuffers).map(tc => ({
          function: { name: tc.name, arguments: tc.arguments },
          id: tc.id,
        }));
        console.log('AI requested tool calls (from stream):', toolCallsData.map(tc => tc.function.name));

        // Reuse existing tool handling code with reconstructed data
        const choice = { message: { content: fullContent || null, tool_calls: toolCallsData } };
        const data = { choices: [choice] };

        // Fall through to existing tool handling below
        // We need to process tools and return a single JSON response
        const toolChoice = data.choices[0];
        if (toolChoice.message.tool_calls && toolChoice.message.tool_calls.length > 0) {
          console.log('Processing tool calls:', toolChoice.message.tool_calls.map((tc: ToolCall) => tc.function.name));
          
          const toolResults: string[] = [];
          let restoredTicketsForWidget: RestoredTickets | null = null;
          
          // Process all tool calls (reusing existing tool handling code)
          for (const toolCall of toolChoice.message.tool_calls) {
        toolCall.function.arguments = fillToolArgsJson(toolCall.function.name, toolCall.function.arguments);
        if (toolCall.function.name === 'request_human_support' && !humanToolAvailable) {
          toolResults.push("There is no live chat employee available right now. I can send your message to the support team (I'll need your email address), or email you a copy of this conversation.");
        } else if (toolCall.function.name === 'request_human_support') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing request_human_support with args:', args);
            
            // Call the request-human-support function internally
            const supportResponse = await supabase.functions.invoke('request-human-support', {
              body: {
                conversationId: conversationId,
                userEmail: args.user_email || undefined
              }
            });
            
            if (supportResponse.error) {
              console.error('Error calling request-human-support:', supportResponse.error);
              toolResults.push("I tried to connect you with our support team, but encountered an issue. Please try clicking the person icon (👤) in the chat header.");
            } else {
              console.log('Successfully escalated to human support');
              toolResults.push("I've connected you with our support team! An agent has been notified and will join this conversation shortly to assist you personally.");
            }
          } catch (toolError) {
            console.error('Error executing request_human_support:', toolError);
            toolResults.push("I encountered an issue while trying to connect you with support. Please try clicking the person icon (👤) in the chat header.");
          }
        } else if (toolCall.function.name === 'send_email_summary') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing send_email_summary with args:', args);
            
            // Validate email if provided
            let validatedEmail = args.user_email;
            if (validatedEmail) {
              validatedEmail = validatedEmail.trim().toLowerCase();
              console.log('Validated email for summary:', validatedEmail);
            }
            
            // GDPR consent gate (code-level enforcement)
            if (!(await hasExplicitConsent())) {
              console.log('[ai-chat] send_email_summary blocked — no explicit consent yet');
              toolResults.push(consentGateReply());
              continue;
            }
            // Log GDPR consent + call the send-chat-summary function internally
            logLeadCaptureConsent('lead_capture_email_recap').catch(() => {});
            const emailResponse = await supabase.functions.invoke('send-chat-summary', {
              body: {
                conversationId: conversationId,
                userEmail: validatedEmail || undefined
              }
            });
            
            if (emailResponse.error) {
              console.error('Error calling send-chat-summary:', emailResponse.error);
              toolResults.push("I tried to email you the conversation, but encountered an issue. Please try again or contact support.");
            } else {
              console.log('Successfully sent email summary');
              const emailData = emailResponse.data;
              if (validatedEmail) {
                toolResults.push(`Perfect! I've sent a complete copy of our conversation to ${validatedEmail}. You should receive it within a few minutes. Our team will also follow up with you soon!`);
              } else {
                toolResults.push("I've notified our team about this conversation and they'll reach out to you soon!");
              }
            }
          } catch (toolError) {
            console.error('Error executing send_email_summary:', toolError);
            toolResults.push("I encountered an issue while trying to email the conversation. Please try clicking the email icon (✉️) in the chat header.");
          }
        } else if (toolCall.function.name === 'schedule_callback') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing schedule_callback with args:', args);
            
            const reason = args.reason || 'General consultation';
            const preferredTime = args.preferred_time || 'at your convenience';
            
            // Use widget-specific calendar link if configured, otherwise fall back to default
            const calendarUrl = defaultCalendarUrl;
            
            if (!calendarUrl || (!widgetConfig?.appointment_scheduling_enabled && !widgetConfig?.appointment_calendar_link)) {
              toolResults.push("I'm sorry, appointment scheduling is not currently available for this widget. Please contact our support team directly for assistance.");
              continue;
            }
            // GDPR consent gate (code-level enforcement)
            if (!(await hasExplicitConsent())) {
              console.log('[ai-chat] schedule_callback blocked — no explicit consent yet');
              toolResults.push(consentGateReply());
              continue;
            }
            toolResults.push(
              `You can pick a time that works best here:\n\n${calendarUrl}\n\n` +
              `If you'd like, you can also share any additional details about the project and we'll review it before the call.`
            );

            console.log('Successfully provided calendar scheduling link');

            // Log GDPR consent + fire-and-forget strategist recap to Roy.
            // Idempotency is enforced inside send-strategist-recap via chat_conversations.recap_sent_at.
            logLeadCaptureConsent('lead_capture_callback').catch(() => {});
            try {
              supabase.functions.invoke('send-strategist-recap', {
                body: {
                  conversationId,
                  widgetId: widgetConfig?.id,
                  triggerReason: args.reason || null,
                },
              }).then((r) => {
                if (r.error) console.error('[ai-chat] strategist recap invoke error:', r.error);
                else console.log('[ai-chat] strategist recap dispatched');
              }).catch((e) => console.error('[ai-chat] strategist recap dispatch failed:', e));
            } catch (recapErr) {
              console.error('[ai-chat] failed to dispatch strategist recap:', recapErr);
            }
          } catch (toolError) {
            console.error('Error executing schedule_callback:', toolError);
            const fallbackUrl = defaultCalendarUrl;
            toolResults.push(fallbackUrl
              ? `I encountered an issue setting up the callback. Please visit our calendar directly at ${fallbackUrl} to schedule a time.`
              : "I encountered an issue setting up the callback. I can send your message to the support team instead if you share your email address.");
          }
        } else if (toolCall.function.name === 'create_support_ticket') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing create_support_ticket with args:', args);
            
            // Validate email is provided
            if (!args.visitorEmail || !args.visitorEmail.trim()) {
              toolResults.push("I need your email address before I can create a support ticket. This allows us to send you updates about your ticket. What email address should I use?");
            } else {
              // Basic email validation
              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
              if (!emailRegex.test(args.visitorEmail.trim())) {
                toolResults.push("That doesn't appear to be a valid email address. Please provide a valid email so I can create your support ticket.");
              } else {
                // Call the create-support-ticket function
                // Forward visitor session headers for authentication
                const visitorSessionToken = req.headers.get('x-visitor-session-token');
                const visitorSessionId = req.headers.get('x-visitor-session-id');
                const ticketHeaders: Record<string, string> = {};
                if (visitorSessionToken) ticketHeaders['x-visitor-session-token'] = visitorSessionToken;
                if (visitorSessionId) ticketHeaders['x-visitor-session-id'] = visitorSessionId;
                
                const ticketResponse = await supabase.functions.invoke('create-support-ticket', {
                  headers: ticketHeaders,
                  body: {
                    widgetId: widgetConfig?.id || null,
                    conversationId: conversationId,
                    subject: args.subject,
                    description: args.description,
                    priority: args.priority || 'medium',
                    visitorEmail: args.visitorEmail.trim()
                  }
                });
                
                if (ticketResponse.error) {
                  console.error('Error calling create-support-ticket:', ticketResponse.error);
                  toolResults.push("I tried to create a support ticket but encountered an issue. Please try again or contact our support team directly.");
                } else {
                  console.log('Successfully created support ticket');
                  const ticket = ticketResponse.data?.ticket;
                  toolResults.push(ticketCreatedText(resolveVisitorLang(String(message || ''), widgetConfig?.default_language), {
                    ticketNumber: ticket?.ticket_number, subject: args.subject, priority: args.priority, email: args.visitorEmail.trim(), showTicketsTab: true,
                  }));
                }
              }
            }
          } catch (toolError) {
            console.error('Error executing create_support_ticket:', toolError);
            toolResults.push("I encountered an issue while creating the support ticket. Please try again.");
          }
        } else if (toolCall.function.name === 'recover_tickets_by_email') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing recover_tickets_by_email with args:', args);
            
            const email = args.email?.trim().toLowerCase();
            if (!email) {
              toolResults.push("I need your email address to recover your tickets. What email did you use when creating them?");
            } else {
              // Call the send-ticket-otp function to send verification code
              const otpResponse = await supabase.functions.invoke('send-ticket-otp', {
                body: {
                  email: email,
                  widgetId: widgetConfig?.id || null
                }
              });
              
              if (otpResponse.error) {
                console.error('Error calling send-ticket-otp:', otpResponse.error);
                toolResults.push("I encountered an issue sending the verification code. Please try again in a moment.");
              } else {
                console.log('Successfully sent OTP for ticket recovery');
                toolResults.push(
                  `📧 **Verification Code Sent!**\n\n` +
                  `I've sent a 6-digit verification code to **${email}**.\n\n` +
                  `Please check your email (including spam folder) and **reply here with the code** when you receive it.\n\n` +
                  `Once verified, I'll restore all your previous tickets!`
                );
              }
            }
          } catch (toolError) {
            console.error('Error executing recover_tickets_by_email:', toolError);
            toolResults.push("I encountered an issue while trying to send the verification code. Please try again.");
          }
        } else if (toolCall.function.name === 'verify_otp_and_restore_tickets') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing verify_otp_and_restore_tickets with args:', args);
            
            const email = args.email?.trim().toLowerCase();
            const otp = args.otp?.trim();
            
            if (!email || !otp) {
              toolResults.push("I need both your email address and the 6-digit code to verify. Please provide both.");
            } else {
              // Call the verify-ticket-otp function
              const verifyResponse = await supabase.functions.invoke('verify-ticket-otp', {
                body: {
                  email: email,
                  otp: otp,
                  widgetId: widgetConfig?.id || null
                }
              });
              
              if (verifyResponse.error) {
                console.error('Error calling verify-ticket-otp:', verifyResponse.error);
                toolResults.push("The verification code is invalid or expired. Please check the code and try again, or request a new one.");
              } else {
                const data = verifyResponse.data;
                if (data?.success) {
                  const ticketCount = data.tickets?.length || 0;
                  console.log('Successfully verified OTP, found', ticketCount, 'tickets');
                  
                  // Find the most recent conversation from tickets for chat history restoration
                  let mostRecentConversationId: string | null = null;
                  const tickets = data.tickets || [];
                  if (tickets.length > 0) {
                    // Tickets are already sorted by created_at desc, so first one with conversation_id is most recent
                    const ticketWithConvo = tickets.find((t: Dynamic) => t.conversation_id);
                    if (ticketWithConvo) {
                      mostRecentConversationId = ticketWithConvo.conversation_id;
                      console.log('Found most recent conversation:', mostRecentConversationId);
                    }
                  }
                  
                  // Store restored tickets data to be sent back to frontend for persistent storage
                  restoredTicketsForWidget = {
                    email: email,
                    tickets: tickets,
                    widgetId: widgetConfig?.id || null,
                    conversationId: mostRecentConversationId // Include conversation for chat history restoration
                  };
                  
                  if (ticketCount > 0) {
                    const chatHistoryNote = mostRecentConversationId 
                      ? `\n\nI've also restored your chat history from your most recent conversation!`
                      : '';
                    toolResults.push(
                      `✅ **Tickets Restored Successfully!**\n\n` +
                      `I found **${ticketCount} ticket${ticketCount > 1 ? 's' : ''}** linked to your email.\n\n` +
                      `Your tickets are now available in the **Tickets** tab and will remain accessible even after refreshing the page.${chatHistoryNote}\n\n` +
                      `Is there anything specific about your tickets I can help you with?`
                    );
                  } else {
                    toolResults.push(
                      `✅ **Verification Successful!**\n\n` +
                      `However, I didn't find any tickets linked to **${email}**.\n\n` +
                      `If you believe you had tickets with a different email address, let me know and we can try that one instead. Or if you have a new issue, I can help create a ticket for you!`
                    );
                  }
                } else {
                  toolResults.push("The verification code appears to be invalid or expired. Please check the code and try again, or I can send you a new one.");
                }
              }
            }
          } catch (toolError) {
            console.error('Error executing verify_otp_and_restore_tickets:', toolError);
            toolResults.push("I encountered an issue while verifying the code. Please try again or request a new verification code.");
          }
        } else if (toolCall.function.name === 'lookup_tickets') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing lookup_tickets with args:', args);
            
            const email = args.email?.trim().toLowerCase();
            if (!email) {
              toolResults.push("I need your email address to look up your tickets. What email did you use when creating them?");
            } else {
              // Query tickets by email using Supabase
              const { data: tickets, error: ticketsError } = await supabase
                .from('support_tickets')
                .select('id, ticket_number, subject, description, status, priority, created_at, updated_at, resolved_at')
                .eq('visitor_email', email)
                .eq('widget_id', widgetConfig?.id)
                .order('created_at', { ascending: false })
                .limit(10);
              
              if (ticketsError) {
                console.error('Error fetching tickets:', ticketsError);
                toolResults.push("I had trouble looking up your tickets. Please try again or use the Tickets tab to view them.");
              } else if (!tickets || tickets.length === 0) {
                toolResults.push(`I couldn't find any tickets associated with **${email}**. If you created tickets with a different email, please let me know that email address. You can also create a new ticket if you have a new issue.`);
              } else {
                // Format ticket information for the AI to use
                let ticketSummary = `📋 **Found ${tickets.length} ticket${tickets.length > 1 ? 's' : ''} for ${email}:**\n\n`;
                
                for (const ticket of tickets) {
                  const statusEmojiMap: Record<string, string> = {
                    'open': '🔵',
                    'in_progress': '🟡',
                    'resolved': '✅',
                    'closed': '⬜'
                  };
                  const statusEmoji = statusEmojiMap[ticket.status as string] || '⚪';
                  
                  const priorityLabelMap: Record<string, string> = {
                    'low': 'Low',
                    'medium': 'Medium',
                    'high': 'High',
                    'urgent': '🔴 Urgent'
                  };
                  const priorityLabel = priorityLabelMap[ticket.priority as string] || ticket.priority;
                  
                  const createdDate = new Date(ticket.created_at).toLocaleDateString();
                  
                  ticketSummary += `**${ticket.ticket_number}** ${statusEmoji} ${ticket.status.replace('_', ' ')}\n`;
                  ticketSummary += `Subject: ${ticket.subject}\n`;
                  ticketSummary += `Priority: ${priorityLabel} | Created: ${createdDate}\n`;
                  if (ticket.resolved_at) {
                    ticketSummary += `Resolved: ${new Date(ticket.resolved_at).toLocaleDateString()}\n`;
                  }
                  ticketSummary += `\n`;
                }
                
                ticketSummary += `\nYou can view full details and respond to these tickets in the **Tickets** tab. Is there anything specific about these tickets I can help you with?`;
                
                toolResults.push(ticketSummary);
              }
            }
          } catch (toolError) {
            console.error('Error executing lookup_tickets:', toolError);
            toolResults.push("I encountered an issue while looking up your tickets. Please try using the Tickets tab to view them.");
          }
        } else if (toolCall.function.name === 'resolve_support_session') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing resolve_support_session with args:', args);
            
            const reason = args.reason || 'Visitor requested to end human support';
            
            // Find active support session for this conversation
            const { data: activeSession, error: sessionError } = await supabase
              .from('support_sessions')
              .select('id, status')
              .eq('conversation_id', conversationId)
              .in('status', ['pending', 'active'])
              .maybeSingle();
            
            if (sessionError) {
              console.error('Error finding support session:', sessionError);
              toolResults.push("I couldn't find an active support session, but I'm here to help you now! What can I assist you with?");
            } else if (!activeSession) {
              toolResults.push("There's no active support session at the moment. I'm ready to assist you - how can I help?");
            } else {
              // Resolve the session
              const { error: updateError } = await supabase
                .from('support_sessions')
                .update({
                  status: 'resolved',
                  resolved_at: new Date().toISOString(),
                  updated_at: new Date().toISOString()
                })
                .eq('id', activeSession.id);
              
              if (updateError) {
                console.error('Error resolving support session:', updateError);
                toolResults.push("I had trouble ending the support session, but I'll do my best to help you directly. What do you need?");
              } else {
                console.log('Successfully resolved support session:', activeSession.id, 'Reason:', reason);
                
                // Add a system message to the conversation
                await supabase
                  .from('chat_messages')
                  .insert({
                    conversation_id: conversationId,
                    role: 'assistant',
                    content: `✅ Support session ended. Reason: ${reason}`,
                    is_human_agent: false
                  });
                
                toolResults.push(
                  `✅ **Support Session Ended**\n\n` +
                  `I've ended the human support session and I'm back to assist you!\n\n` +
                  `How can I help you today?`
                );
              }
            }
          } catch (toolError) {
            console.error('Error executing resolve_support_session:', toolError);
            toolResults.push("I encountered an issue ending the support session, but I'm here to help. What do you need?");
          }
        } else if (toolCall.function.name === 'close_conversation') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing close_conversation with args:', args);
            
            const reason = args.reason || 'User requested closure';
            
            // Check if there's an active support session for this conversation
            const { data: activeSession, error: sessionError } = await supabase
              .from('support_sessions')
              .select('id, status')
              .eq('conversation_id', conversationId)
              .in('status', ['pending', 'active'])
              .maybeSingle();
            
            if (sessionError) {
              console.error('Error checking support session:', sessionError);
            }
            
            // If there's an active session, mark it as resolved
            if (activeSession) {
              const { error: updateError } = await supabase
                .from('support_sessions')
                .update({
                  status: 'resolved',
                  resolved_at: new Date().toISOString(),
                  updated_at: new Date().toISOString()
                })
                .eq('id', activeSession.id);
              
              if (updateError) {
                console.error('Error resolving support session:', updateError);
              } else {
                console.log('Successfully resolved support session:', activeSession.id);
              }
            }
            
            // Add a system message to the conversation
            await supabase
              .from('chat_messages')
              .insert({
                conversation_id: conversationId,
                role: 'assistant',
                content: `🔒 Conversation closed by visitor. Reason: ${reason}`,
                is_human_agent: false
              });
            
            // Build the closing message with rating prompt and email summary offer
            let closingMessage = `✅ **Conversation Closed**\n\n`;
            closingMessage += `Thank you for chatting with us today! I've marked this conversation as resolved.\n\n`;
            closingMessage += `⭐ **Before you go, we'd love your feedback!**\n`;
            closingMessage += `How would you rate your experience today? (1-5 stars, or just say "great", "good", "okay", "bad")\n\n`;
            closingMessage += `📧 Would you also like me to email you a summary of our conversation? Just reply with your email address.\n\n`;
            closingMessage += `If you need any further assistance in the future, feel free to start a new conversation. Have a great day! 👋`;
            
            toolResults.push(closingMessage);
            console.log('Successfully closed conversation');
          } catch (toolError) {
            console.error('Error executing close_conversation:', toolError);
            toolResults.push("I encountered an issue while closing the conversation. The conversation may still be active, but you can safely leave whenever you're ready.");
          }
        } else if (toolCall.function.name === 'submit_rating') {
          try {
            const args = JSON.parse(toolCall.function.arguments);
            console.log('Executing submit_rating with args:', args);
            
            const rating = Math.min(5, Math.max(1, Math.round(args.rating || 3)));
            const feedback = typeof args.feedback === 'string'
              ? ((): string | null => {
                  const sanitized = sanitizePlainText(args.feedback, 500);
                  return sanitized.length > 0 ? sanitized : null;
                })()
              : null;
            
            // Find the support session for this conversation and update the rating
            const { data: session, error: sessionError } = await supabase
              .from('support_sessions')
              .select('id')
              .eq('conversation_id', conversationId)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            
            if (sessionError) {
              console.error('Error finding support session:', sessionError);
            }
            
            if (session) {
              const { error: updateError } = await supabase
                .from('support_sessions')
                .update({
                  customer_rating: rating,
                  rating_feedback: feedback,
                  rated_at: new Date().toISOString(),
                  updated_at: new Date().toISOString()
                })
                .eq('id', session.id);
              
              if (updateError) {
                console.error('Error saving rating:', updateError);
              } else {
                console.log('Successfully saved rating:', rating, 'for session:', session.id);
              }
            }
            
            // Build thank you message based on rating
            const ratingEmojis = ['😞', '😕', '😐', '😊', '🌟'];
            const ratingEmoji = ratingEmojis[rating - 1] || '😊';
            
            let thankYouMessage = `${ratingEmoji} **Thank you for your ${rating}-star rating!**\n\n`;
            
            if (rating >= 4) {
              thankYouMessage += `We're thrilled you had a great experience! Your feedback helps us continue providing excellent service.\n\n`;
            } else if (rating === 3) {
              thankYouMessage += `We appreciate your honest feedback. We're always looking to improve our service.\n\n`;
            } else {
              thankYouMessage += `We're sorry to hear your experience wasn't ideal. Your feedback is valuable and we'll work to do better.\n\n`;
            }
            
            thankYouMessage += `📧 Would you like me to email you a summary of our conversation? Just share your email address.\n\n`;
            thankYouMessage += `Thank you for choosing us! Take care! 👋`;
            
            toolResults.push(thankYouMessage);
            console.log('Successfully submitted rating');
          } catch (toolError) {
            console.error('Error executing submit_rating:', toolError);
            toolResults.push("Thank you for your feedback! We appreciate you taking the time to rate your experience. 🙏");
          }
        }
      }
      
      // Combine AI's message with tool results
      const combinedResponse = [];
      if (toolChoice.message.content) {
        combinedResponse.push(toolChoice.message.content);
      }
      combinedResponse.push(...toolResults);
      
      const { sanitized: fullToolResponse, strippedCount: toolStripped1 } = sanitizeResponseUrls(combinedResponse.join('\n\n'), verifiedUrls);
      if (toolStripped1 > 0) { logHallucinationEvent(supabase, widgetConfig?.id || null, conversationId || null, 'url_stripped', { urlsStrippedCount: toolStripped1, ragResultsCount: ragCsvCount + ragDocCount, maxSimilarityScore: maxSimilarity, querySnippet: message, model }); }
      
      // Persist tool-call AI response to DB
      if (conversationId && fullToolResponse && fullToolResponse.trim()) {
        try {
          await supabase
            .from('chat_messages')
            .insert({
              conversation_id: conversationId,
              role: 'assistant',
              content: fullToolResponse,
              is_human_agent: false
            });
          console.log('[ai-chat] Persisted tool-call assistant response to DB');
        } catch (persistError) {
          console.error('[ai-chat] Failed to persist tool-call assistant response:', persistError);
        }
      }
      
      const responseData: Record<string, Dynamic> = { 
        response: fullToolResponse,
        silent: false,
        isSearchingKnowledge: hasKnowledgeToSearch
      };
      
      if (restoredTicketsForWidget) {
        responseData.restoredTickets = restoredTicketsForWidget;
      }
      
      if (conversationId && conversationHistory.length >= 2) {
        generateTitleInBackground(supabase, conversationId, conversationHistory, message, apiUrl, apiKey, model);
      }
      
      return new Response(JSON.stringify(responseData), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
        } // end if toolChoice.message.tool_calls
      }
    } else {
      // === NON-STREAMING PATH (forced tool calls, custom providers, etc.) ===
      const data = await response.json();
      const choice = data.choices[0];

      if (choice.message.tool_calls && choice.message.tool_calls.length > 0) {
        console.log('AI requested tool calls:', choice.message.tool_calls.map((tc: ToolCall) => tc.function.name));
        
        const toolResults: string[] = [];
        
        for (const toolCall of choice.message.tool_calls) {
          toolCall.function.arguments = fillToolArgsJson(toolCall.function.name, toolCall.function.arguments);
          if (toolCall.function.name === 'request_human_support' && humanToolAvailable) {
            try {
              const args = JSON.parse(toolCall.function.arguments);
              const supportResponse = await supabase.functions.invoke('request-human-support', {
                body: { conversationId: conversationId, userEmail: args.user_email || undefined }
              });
              toolResults.push(supportResponse.error 
                ? "I tried to connect you with our support team, but encountered an issue. Please try clicking the person icon (👤) in the chat header."
                : "I've connected you with our support team! An agent has been notified and will join this conversation shortly.");
            } catch (toolError) {
              toolResults.push("I encountered an issue while trying to connect you with support.");
            }
          }
          // Other tool calls handled via streaming path above
        }

        const combinedResponse = [];
        if (choice.message.content) combinedResponse.push(choice.message.content);
        combinedResponse.push(...toolResults);
        const { sanitized: fullToolResponse, strippedCount: toolStripped2 } = sanitizeResponseUrls(combinedResponse.join('\n\n'), verifiedUrls);

        if (conversationId && fullToolResponse && fullToolResponse.trim()) {
          await supabase.from('chat_messages').insert({
            conversation_id: conversationId, role: 'assistant', content: fullToolResponse, is_human_agent: false
          });
        }

        if (conversationId && conversationHistory.length >= 2) {
          generateTitleInBackground(supabase, conversationId, conversationHistory, message, apiUrl, apiKey, model);
        }

        return new Response(JSON.stringify({ response: fullToolResponse, silent: false, isSearchingKnowledge: hasKnowledgeToSearch }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Regular non-streaming response
      if (!choice?.message?.content || !String(choice.message.content).trim()) {
        return new Response(JSON.stringify({ error: 'The assistant could not generate a reply. Please try again.', code: 'empty_response' }), {
          status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { sanitized: aiResponse, strippedCount: nonStreamStripped } = sanitizeResponseUrls(choice.message.content, verifiedUrls);
      if (nonStreamStripped > 0) { logHallucinationEvent(supabase, widgetConfig?.id || null, conversationId || null, 'url_stripped', { urlsStrippedCount: nonStreamStripped, ragResultsCount: ragCsvCount + ragDocCount, maxSimilarityScore: maxSimilarity, querySnippet: message, model }); }
      console.log('AI response received successfully');

      if (conversationId && aiResponse && aiResponse.trim()) {
        await supabase.from('chat_messages').insert({
          conversation_id: conversationId, role: 'assistant', content: aiResponse, is_human_agent: false
        });
        console.log('[ai-chat] Persisted assistant response to DB');
      }

      if (conversationId && conversationHistory.length >= 2) {
        generateTitleInBackground(supabase, conversationId, conversationHistory, message, apiUrl, apiKey, model);
      }

      return new Response(JSON.stringify({ response: aiResponse, isSearchingKnowledge: hasKnowledgeToSearch }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } catch (error) {
    console.error('Error in ai-chat function:', error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
};

// Order matters: prove conversation ownership first, then de-duplicate the turn, then answer.
serve(withConversationAccess(withTurnTracking(handleChat as (req: Request) => Promise<Response>)));
