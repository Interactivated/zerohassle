/**
 * Shared utilities for visitor session validation with HMAC signatures
 * This provides cryptographic protection against session spoofing
 */

/**
 * Creates an HMAC-SHA256 signature for a visitor session ID
 */
export async function signVisitorSession(sessionId: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(sessionId);
  
  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  
  const signature = await crypto.subtle.sign('HMAC', key, messageData);
  
  // Convert to hex string
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verifies an HMAC-SHA256 signature for a visitor session ID
 */
export async function verifyVisitorSession(
  sessionId: string, 
  signature: string, 
  secret: string
): Promise<boolean> {
  try {
    const expectedSignature = await signVisitorSession(sessionId, secret);
    
    // Constant-time comparison to prevent timing attacks
    if (expectedSignature.length !== signature.length) {
      return false;
    }
    
    let result = 0;
    for (let i = 0; i < expectedSignature.length; i++) {
      result |= expectedSignature.charCodeAt(i) ^ signature.charCodeAt(i);
    }
    
    return result === 0;
  } catch (error) {
    console.error('[verifyVisitorSession] Error:', error);
    return false;
  }
}

/**
 * Parses a signed session token in format "sessionId.signature"
 */
export function parseSignedToken(token: string): { sessionId: string; signature: string } | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  
  const lastDotIndex = token.lastIndexOf('.');
  if (lastDotIndex === -1 || lastDotIndex === 0 || lastDotIndex === token.length - 1) {
    return null;
  }
  
  return {
    sessionId: token.substring(0, lastDotIndex),
    signature: token.substring(lastDotIndex + 1)
  };
}

/**
 * Validates a visitor session from request headers
 * Returns the validated session ID or null if invalid
 */
export async function validateVisitorSession(req: Request): Promise<string | null> {
  const secret = Deno.env.get('VISITOR_SESSION_SECRET');
  if (!secret) {
    console.error('[validateVisitorSession] VISITOR_SESSION_SECRET not configured');
    return null;
  }
  
  // Get signed token from header
  const signedToken = req.headers.get('x-visitor-session-token');
  
  // Also check legacy header for backwards compatibility during migration
  const legacySessionId = req.headers.get('x-visitor-session-id');
  
  if (signedToken) {
    const parsed = parseSignedToken(signedToken);
    if (!parsed) {
      console.log('[validateVisitorSession] Invalid token format');
      return null;
    }
    
    const isValid = await verifyVisitorSession(parsed.sessionId, parsed.signature, secret);
    if (!isValid) {
      console.log('[validateVisitorSession] Invalid signature');
      return null;
    }
    
    return parsed.sessionId;
  }
  
  // SECURITY FIX: Legacy unsigned sessions are now rejected
  // Migration period has ended - enforce signed sessions only
  if (legacySessionId) {
    console.log('[validateVisitorSession] REJECTED legacy unsigned session - signed token required');
    return null; // Enforce signed sessions only
  }
  
  return null;
}

/**
 * Validates that a visitor session matches a conversation
 */
export async function validateConversationAccess(
  req: Request,
  conversationId: string,
  supabase: any
): Promise<{ valid: boolean; sessionId: string | null; error?: string }> {
  const sessionId = await validateVisitorSession(req);
  
  if (!sessionId) {
    return { valid: false, sessionId: null, error: 'Invalid or missing session token' };
  }
  
  // Verify the session matches the conversation owner
  const { data: conversation, error } = await supabase
    .from('chat_conversations')
    .select('visitor_session_id')
    .eq('id', conversationId)
    .single();
  
  if (error || !conversation) {
    return { valid: false, sessionId, error: 'Conversation not found' };
  }
  
  if (conversation.visitor_session_id !== sessionId) {
    console.log('[validateConversationAccess] Session mismatch:', {
      provided: sessionId,
      expected: conversation.visitor_session_id
    });
    return { valid: false, sessionId, error: 'Session does not own this conversation' };
  }
  
  return { valid: true, sessionId };
}
