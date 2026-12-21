// Access gate for ai-chat. The function works with the service role, so it
// must prove that the caller owns the conversation before anything is read or
// written for it (including the idempotent reply replay in turns.ts).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { corsHeaders, enforceRateLimits, RATE_LIMIT_PRESETS } from '../_shared/cors.ts';
import { authorizeAnonymousCaller, authorizeConversationCaller } from '../_shared/conversation-access.ts';
import type { SupabaseDatabaseClient } from '../_shared/auth.ts';

type Handler = (req: Request) => Promise<Response>;

export interface AccessOptions { client?: SupabaseDatabaseClient }

const deny = (message: string, status: number) =>
  new Response(JSON.stringify({ error: message, code: 'unauthorized' }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

/** Visitors may only speak as themselves; any other role in the body is refused. */
export function hasForbiddenRole(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const role = (body as { role?: unknown }).role;
  return role !== undefined && role !== null && role !== 'user';
}

export function withConversationAccess(inner: Handler, opts: AccessOptions = {}): Handler {
  return async (req: Request) => {
    if (req.method !== 'POST') return inner(req);

    let body: unknown = null;
    try { body = await req.clone().json(); } catch { return deny('Invalid request body', 400); }
    if (hasForbiddenRole(body)) return deny('Only visitor messages are accepted', 403);

    const conversationId = (body as { conversationId?: unknown } | null)?.conversationId;
    const sb = opts.client
      ?? (createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!) as unknown as SupabaseDatabaseClient);

    if (conversationId === undefined || conversationId === null || conversationId === '') {
      // No conversation yet: still require a signed visitor session or a signed-in user.
      return (await authorizeAnonymousCaller(req, sb)) ? inner(req) : deny('Unauthorized', 403);
    }
    if (typeof conversationId !== 'string' || conversationId.length > 100) {
      return deny('Invalid conversationId', 400);
    }

    const caller = await authorizeConversationCaller(req, sb, conversationId);
    if (!caller.allowed) {
      console.warn('[ai-chat] conversation access denied');
      return deny('Unauthorized', 403);
    }

    // Buckets keyed on verified identity: changing network headers does not
    // reset them. (The per-address bucket lives in the handler itself.)
    const limited = enforceRateLimits([
      { key: caller.via === 'visitor' ? `ai-chat:session:${caller.sessionId}` : null, config: RATE_LIMIT_PRESETS.AI_CHAT },
      { key: caller.via === 'internal' ? null : `ai-chat:conversation:${conversationId}`, config: RATE_LIMIT_PRESETS.AI_CHAT },
    ], corsHeaders);
    if (limited) return limited;

    return inner(req);
  };
}
