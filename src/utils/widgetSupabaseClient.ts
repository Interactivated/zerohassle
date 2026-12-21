import { createClient, SupabaseClient, FunctionInvokeOptions } from '@supabase/supabase-js';

/**
 * Backend function replies differ per function, so callers read the fields
 * they need. This is the widget's one deliberately untyped boundary: it
 * covers both the reply and the error of a backend call.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type InvokeData = any;

/** Extra information the chat stream sends alongside the text. */
export type StreamMeta = Record<string, unknown>;
import type { Database } from '@/integrations/supabase/types';
import { getSessionHeaders, getSessionHeadersSync, initializeSession, setSupabaseConfig } from '@/utils/visitorSession';

let supabaseClient: SupabaseClient<Database> | null = null;
let sessionInitPromise: Promise<void> | null = null;
let storedSupabaseUrl: string = '';
let storedSupabaseKey: string = '';

export const initSupabase = async (supabaseUrl?: string, supabaseKey?: string) => {
  const url = supabaseUrl || import.meta.env.VITE_SUPABASE_URL;
  const key = supabaseKey || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  
  // Store for later use by streaming function
  storedSupabaseUrl = url;
  storedSupabaseKey = key;
  
  // CRITICAL: Set Supabase config for visitor session signing
  // This must happen before initializeSession() so tokens can be fetched
  if (url && key) {
    setSupabaseConfig(url, key);
  }
  
  if (!supabaseClient) {
    supabaseClient = createClient<Database>(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'zerohassle-widget-auth',
      },
    });
  }
  
  // Initialize signed session token - store the promise for awaiting
  if (!sessionInitPromise) {
    sessionInitPromise = initializeSession().catch(err => {
      console.warn('[widgetSupabaseClient] Session init failed:', err);
    });
  }
  
  return supabaseClient;
};

/**
 * Ensures the session is initialized before proceeding
 * Call this before making API calls that require session headers
 */
export const ensureSessionReady = async (): Promise<void> => {
  if (sessionInitPromise) {
    await sessionInitPromise;
  }
};

export const getSupabaseClient = () => supabaseClient;

/** The backend address this widget was started with. */
export const getSupabaseUrl = (): string => storedSupabaseUrl || import.meta.env.VITE_SUPABASE_URL || '';

/**
 * Wrapper for invoking edge functions with visitor session headers
 * This ensures all widget function calls include the cryptographically signed session token
 * Uses async header fetch to ensure signed token is available
 */
export const invokeWithSession = async (
  functionName: string,
  options?: FunctionInvokeOptions
): Promise<{ data: InvokeData; error: InvokeData }> => {
  const client = getSupabaseClient();
  if (!client) {
    return { data: null, error: new Error('Supabase client not initialized') };
  }
  
  // Ensure session is initialized before getting headers
  await ensureSessionReady();
  
  // Get session headers asynchronously to ensure signed token is fetched
  const sessionHeaders = await getSessionHeaders();
  
  console.log('[invokeWithSession] Calling', functionName, 'with headers:', Object.keys(sessionHeaders));
  
  // Merge session headers with any existing headers
  const mergedOptions: FunctionInvokeOptions = {
    ...options,
    headers: {
      ...sessionHeaders,
      ...options?.headers,
    },
  };
  
  return client.functions.invoke(functionName, mergedOptions);
};

/**
 * Invoke an edge function expecting an SSE stream response.
 * Falls back to JSON if the response is not SSE.
 * Calls onDelta for each content chunk, onDone when complete.
 */
export const invokeStreamingWithSession = async (
  functionName: string,
  body: unknown,
  callbacks: {
    onDelta: (text: string) => void;
    onMeta?: (meta: StreamMeta) => void;
    onDone: (fullContent: string) => void;
    onError?: (error: Error) => void;
  }
): Promise<void> => {
  await ensureSessionReady();
  const sessionHeaders = await getSessionHeaders();

  const supabaseUrl = storedSupabaseUrl || import.meta.env.VITE_SUPABASE_URL;
  const supabaseKey = storedSupabaseKey || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase not initialized — call initSupabase() first');
  }

  const url = `${supabaseUrl}/functions/v1/${functionName}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': supabaseKey,
      'Authorization': `Bearer ${supabaseKey}`,
      ...sessionHeaders,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const errorText = await resp.text();
    let errorMsg = 'AI service error';
    try { errorMsg = JSON.parse(errorText).error || errorMsg; } catch { /* not JSON: keep the default message */ }
    throw new Error(errorMsg);
  }

  const contentType = resp.headers.get('Content-Type') || '';

  // If not SSE, fall back to JSON parsing
  if (!contentType.includes('text/event-stream')) {
    const data = await resp.json();
    if (data.error) throw new Error(data.error);
    if (data.response) {
      callbacks.onDelta(data.response);
      callbacks.onDone(data.response);
    } else if (data.silent !== true) {
      // No reply and not an intentional silent turn → treat as a failed turn.
      throw new Error('Empty reply');
    }
    return;
  }

  // Parse SSE stream
  const reader = resp.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';

  // Helper: yield to the event loop so React can render each delta progressively.
  // Without this, if the proxy delivers the entire body in one chunk,
  // all setMessages calls batch into a single React render and the user
  // sees the complete answer appear at once instead of streaming.
  const yieldToUI = () => new Promise<void>(resolve => setTimeout(resolve, 0));

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx: number;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      let line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (!line.startsWith('data: ') || line.trim() === '') continue;

      const jsonStr = line.slice(6).trim();
      if (jsonStr === '[DONE]') continue;

      try {
        const parsed = JSON.parse(jsonStr);
        if (parsed.type === 'meta') {
          callbacks.onMeta?.(parsed);
        } else if (parsed.type === 'delta' && parsed.content) {
          fullContent += parsed.content;
          callbacks.onDelta(parsed.content);
          // Yield after each delta so the browser can paint the updated text
          await yieldToUI();
        } else if (parsed.type === 'done') {
          // Use the sanitized full content from the server
          fullContent = parsed.fullContent || fullContent;
        }
      } catch {
        // skip malformed JSON
      }
    }
  }

  if (!fullContent.trim()) throw new Error('Empty reply');
  callbacks.onDone(fullContent);
};
