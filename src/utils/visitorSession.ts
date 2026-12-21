/**
 * Visitor Session Management
 *
 * The visitor session is created and signed by the server
 * (`sign-visitor-session`). The browser only stores the signed token and
 * sends it back in the `x-visitor-session-token` header; it never chooses
 * its own session ID. Until the first token arrives, a provisional local ID
 * is used for local-only purposes (cache keys); the server ignores it.
 */

const STORAGE_KEY = 'zh_visitor_session_id';
const SIGNED_TOKEN_KEY = 'zh_visitor_signed_token';

// Store Supabase config for use in session signing
// This is needed because in embedded widget context, import.meta.env is not available
let _supabaseUrl: string | null = null;
let _supabaseKey: string | null = null;

/**
 * Set the Supabase configuration for session signing
 * Must be called before getOrCreateSignedToken in embedded widget context
 */
export const setSupabaseConfig = (url: string, key: string): void => {
  _supabaseUrl = url;
  _supabaseKey = key;
  console.log('[VisitorSession] Supabase config set');
};

/**
 * Get the configured Supabase URL
 */
const getSupabaseUrl = (): string | null => {
  // Try stored config first (for embedded widget)
  if (_supabaseUrl) return _supabaseUrl;
  // Fall back to env vars (for main app context)
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) {
    return import.meta.env.VITE_SUPABASE_URL;
  }
  return null;
};

/**
 * Get the configured Supabase key
 */
const getSupabaseKey = (): string | null => {
  // Try stored config first (for embedded widget)
  if (_supabaseKey) return _supabaseKey;
  // Fall back to env vars (for main app context)
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY) {
    return import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  }
  return null;
};

/**
 * Generates a simple browser fingerprint hash based on available browser properties.
 * This is used as a fallback identifier component.
 */
const generateFingerprint = (): string => {
  if (typeof window === 'undefined') return '';
  
  const components = [
    navigator.userAgent,
    navigator.language,
    screen.width,
    screen.height,
    screen.colorDepth,
    new Date().getTimezoneOffset(),
  ];
  
  // Simple hash function
  const str = components.join('|');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
};

/**
 * Generates a UUID v4
 */
const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

/**
 * Extracts the session ID from a signed token ("<sessionId>.<signature>").
 */
export const sessionIdFromToken = (token: string | null | undefined): string | null => {
  if (!token) return null;
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === token.length - 1) return null;
  return token.substring(0, lastDot);
};

/**
 * Gets the visitor session ID.
 * Once a signed token exists, this is the server-issued ID inside it.
 * Before that, a provisional local ID is created and persisted.
 */
export const getVisitorSessionId = (): string => {
  if (typeof window === 'undefined') {
    return generateUUID(); // Server-side fallback
  }
  
  try {
    // The server-issued session always wins
    const signedSessionId = sessionIdFromToken(localStorage.getItem(SIGNED_TOKEN_KEY));
    if (signedSessionId) {
      return signedSessionId;
    }

    // Try to get existing session ID
    const existingId = localStorage.getItem(STORAGE_KEY);
    if (existingId) {
      return existingId;
    }
    
    // Generate new session ID with fingerprint
    const uuid = generateUUID();
    const fingerprint = generateFingerprint();
    const sessionId = `${uuid}-${fingerprint}`;
    
    // Persist to localStorage
    localStorage.setItem(STORAGE_KEY, sessionId);
    
    console.log('[VisitorSession] Created new visitor session:', sessionId.substring(0, 8) + '...');
    return sessionId;
  } catch (error) {
    console.error('[VisitorSession] Error managing session:', error);
    // Return a temporary ID if storage fails
    return generateUUID();
  }
};

/**
 * Gets the signed session token from storage
 */
export const getSignedToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  
  try {
    return localStorage.getItem(SIGNED_TOKEN_KEY);
  } catch {
    return null;
  }
};

/**
 * Stores a signed session token and adopts the session ID it contains.
 */
export const setSignedToken = (token: string): void => {
  if (typeof window === 'undefined') return;
  
  try {
    localStorage.setItem(SIGNED_TOKEN_KEY, token);
    const sessionId = sessionIdFromToken(token);
    if (sessionId) {
      localStorage.setItem(STORAGE_KEY, sessionId);
    }
    console.log('[VisitorSession] Stored signed token');
  } catch (error) {
    console.error('[VisitorSession] Error storing signed token:', error);
  }
};

// A single in-flight request, so parallel callers never mint two sessions.
let pendingTokenRequest: Promise<string | null> | null = null;

const requestSignedToken = async (existingToken: string | null): Promise<string | null> => {
  const supabaseUrl = getSupabaseUrl();
  const supabaseKey = getSupabaseKey();

  if (!supabaseUrl || !supabaseKey) {
    console.error('[VisitorSession] Supabase config not available - call setSupabaseConfig first in widget context');
    return null;
  }

  // The server mints the session ID. A token it issued earlier is sent along
  // so it can be confirmed instead of replaced.
  const response = await fetch(`${supabaseUrl}/functions/v1/sign-visitor-session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': supabaseKey,
    },
    body: JSON.stringify(existingToken ? { existingToken } : {}),
  });

  if (!response.ok) {
    console.error('[VisitorSession] Failed to get signed token:', response.status);
    return null;
  }

  const payload: { signedToken?: unknown } = await response.json();
  if (typeof payload.signedToken === 'string' && sessionIdFromToken(payload.signedToken)) {
    setSignedToken(payload.signedToken);
    return payload.signedToken;
  }

  return null;
};

/**
 * Gets the signed session token, asking the server for one if needed.
 */
export const getOrCreateSignedToken = async (): Promise<string | null> => {
  // A well-formed stored token is reused as is; the server verifies it on every call.
  const existingToken = getSignedToken();
  if (existingToken && sessionIdFromToken(existingToken)) {
    return existingToken;
  }

  if (!pendingTokenRequest) {
    pendingTokenRequest = requestSignedToken(null)
      .catch((error) => {
        console.error('[VisitorSession] Error getting signed token:', error);
        return null;
      })
      .finally(() => {
        pendingTokenRequest = null;
      });
  }
  return pendingTokenRequest;
};

/**
 * Gets session headers for API calls.
 * `x-visitor-session-token` is the credential. `x-visitor-session-id` is
 * informational only: the server never trusts it.
 */
export const getSessionHeaders = async (): Promise<Record<string, string>> => {
  const signedToken = await getOrCreateSignedToken();
  const sessionId = getVisitorSessionId();
  
  const headers: Record<string, string> = {
    'x-visitor-session-id': sessionId,
  };
  
  if (signedToken) {
    headers['x-visitor-session-token'] = signedToken;
  }
  
  return headers;
};

/**
 * Synchronous version of getSessionHeaders for cases where async isn't possible
 * Uses cached signed token if available
 */
export const getSessionHeadersSync = (): Record<string, string> => {
  const sessionId = getVisitorSessionId();
  const signedToken = getSignedToken();
  
  const headers: Record<string, string> = {
    'x-visitor-session-id': sessionId,
  };
  
  if (signedToken) {
    headers['x-visitor-session-token'] = signedToken;
  }
  
  return headers;
};

/**
 * Clears the visitor session ID and signed token (useful for testing or logout scenarios)
 */
export const clearVisitorSession = (): void => {
  if (typeof window === 'undefined') return;
  
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(SIGNED_TOKEN_KEY);
    console.log('[VisitorSession] Cleared visitor session');
  } catch (error) {
    console.error('[VisitorSession] Error clearing session:', error);
  }
};

/**
 * Initialize signed token on page load (call this early in app lifecycle)
 */
export const initializeSession = async (): Promise<void> => {
  try {
    await getOrCreateSignedToken();
  } catch (error) {
    console.error('[VisitorSession] Failed to initialize session:', error);
  }
};
