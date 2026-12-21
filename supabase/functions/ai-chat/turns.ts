// Turn tracking + idempotency for ai-chat. One visitor message (clientMessageId)
// gets exactly one assistant reply; failures are recorded in chat_turns.
// Requests without clientMessageId (older cached widget bundles) pass straight through.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { corsHeaders } from '../_shared/cors.ts';

const CMID_RE = /^[A-Za-z0-9_-]{8,100}$/;
const POLL_MS = 1000;
const MAX_WAIT_MS = 25_000;
const STALE_PROCESSING_MS = 120_000;

type Handler = (req: Request) => Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

/** `client` is only passed by tests, which supply an in-memory stand-in for the database. */
export interface TurnOptions { client?: SupabaseClient; pollMs?: number; maxWaitMs?: number }

export function withTurnTracking(inner: Handler, opts: TurnOptions = {}): Handler {
  return async (req: Request) => {
    if (req.method !== 'POST') return inner(req);
    let body: { clientMessageId?: unknown; conversationId?: unknown } | null = null;
    try { body = await req.clone().json(); } catch { return inner(req); }
    const cmid = typeof body?.clientMessageId === 'string' && CMID_RE.test(body.clientMessageId) ? body.clientMessageId : null;
    const conversationId = typeof body?.conversationId === 'string' ? body.conversationId : null;
    if (!cmid || !conversationId) return inner(req);

    const sb = opts.client ?? createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const pollMs = opts.pollMs ?? POLL_MS;
    const maxWaitMs = opts.maxWaitMs ?? MAX_WAIT_MS;
    const turnStartedAt = new Date().toISOString();

    const findReply = async () => {
      const { data } = await sb.from('chat_messages')
        .select('id, content')
        .eq('conversation_id', conversationId)
        .eq('reply_to_client_message_id', cmid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      return data as { id: string; content: string } | null;
    };
    const replay = (content: string) => json({ response: content, replayed: true, isSearchingKnowledge: false });

    // 1) Claim the turn (or find the existing one).
    const { data: existing } = await sb.from('chat_turns')
      .select('id, status, attempts, updated_at, assistant_message_id')
      .eq('conversation_id', conversationId).eq('client_message_id', cmid).maybeSingle();

    let turnId: string | null = null;
    if (existing) {
      if (existing.status === 'completed') {
        const reply = await findReply();
        if (reply?.content) return replay(reply.content);
        return json({ response: '', silent: true, replayed: true });
      }
      if (existing.status === 'processing' && Date.now() - new Date(existing.updated_at).getTime() < STALE_PROCESSING_MS) {
        // Another request is generating this reply — wait for it instead of generating a second one.
        const deadline = Date.now() + maxWaitMs;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, pollMs));
          const { data: t } = await sb.from('chat_turns').select('status').eq('id', existing.id).maybeSingle();
          if (t?.status === 'completed') {
            const reply = await findReply();
            return reply?.content ? replay(reply.content) : json({ response: '', silent: true, replayed: true });
          }
          if (t?.status === 'failed') break;
        }
        const { data: t2 } = await sb.from('chat_turns').select('status').eq('id', existing.id).maybeSingle();
        if (t2?.status !== 'failed') {
          return json({ error: 'Your previous message is still being answered. Please wait a moment.', code: 'turn_in_progress' }, 409);
        }
      }
      // failed (or stale processing) → retry
      const { data: upd } = await sb.from('chat_turns')
        .update({ status: 'processing', attempts: (existing.attempts || 1) + 1, error_code: null, error_message: null, updated_at: new Date().toISOString() })
        .eq('id', existing.id).neq('status', 'completed').select('id').maybeSingle();
      if (!upd) { const reply = await findReply(); if (reply?.content) return replay(reply.content); }
      turnId = existing.id;
    } else {
      const { data: conv } = await sb.from('chat_conversations').select('widget_id').eq('id', conversationId).maybeSingle();
      const { data: ins, error } = await sb.from('chat_turns')
        .insert({ conversation_id: conversationId, client_message_id: cmid, widget_id: (conv as { widget_id?: string | null } | null)?.widget_id || null, status: 'processing' })
        .select('id').maybeSingle();
      if (error || !ins) {
        // Lost a race with a concurrent request → recurse once to wait on it.
        if (error?.code === '23505') return withTurnTracking(inner, opts)(req);
        console.error('[ai-chat][turns] could not create turn:', error);
        return inner(req);
      }
      turnId = ins.id;
    }

    const markFailed = async (code: string, message: string) => {
      await sb.from('chat_turns').update({ status: 'failed', error_code: code.slice(0, 60), error_message: message.slice(0, 1000), updated_at: new Date().toISOString() }).eq('id', turnId);
    };
    const markCompleted = async () => {
      // Link the newest assistant reply written during this turn.
      const { data: msg } = await sb.from('chat_messages')
        .select('id')
        .eq('conversation_id', conversationId)
        .eq('role', 'assistant')
        .eq('is_human_agent', false)
        .is('reply_to_client_message_id', null)
        .gte('created_at', turnStartedAt)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (msg?.id) await sb.from('chat_messages').update({ reply_to_client_message_id: cmid }).eq('id', msg.id);
      await sb.from('chat_turns').update({ status: 'completed', assistant_message_id: msg?.id || null, updated_at: new Date().toISOString() }).eq('id', turnId);
    };

    let res: Response;
    try {
      res = await inner(req);
    } catch (e) {
      await markFailed('exception', e instanceof Error ? e.message : String(e));
      return json({ error: 'Failed to generate a reply', code: 'turn_failed' }, 500);
    }

    if (!res.ok) {
      let detail = '';
      try { detail = await res.clone().text(); } catch { /* ignore */ }
      await markFailed(`http_${res.status}`, detail);
      return res;
    }

    const ct = res.headers.get('Content-Type') || '';
    if (!ct.includes('text/event-stream') || !res.body) {
      let data: { error?: unknown; silent?: unknown; response?: unknown } | null = null;
      try { data = await res.clone().json(); } catch { /* ignore */ }
      if (data?.error) await markFailed('error_body', String(data.error));
      else if (data?.silent === true || (typeof data?.response === 'string' && data.response.trim())) await markCompleted();
      else await markFailed('empty_response', 'Model returned no content');
      return res;
    }

    // Streaming: watch the stream for a done event; mark the turn when it closes.
    let sawDone = false;
    let tail = '';
    const dec = new TextDecoder();
    const watched = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        tail = (tail + dec.decode(chunk, { stream: true })).slice(-4000);
        if (!sawDone && /"type":"done"/.test(tail)) sawDone = true;
        ctl.enqueue(chunk);
      },
      async flush() {
        // The relay persists the reply after writing `done`, before closing.
        if (sawDone) await markCompleted(); else await markFailed('stream_incomplete', 'Stream closed without a done event');
      },
    }));
    return new Response(watched, { status: res.status, headers: res.headers });
  };
}
