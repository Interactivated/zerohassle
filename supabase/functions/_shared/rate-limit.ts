/**
 * Shared rate limiting utility for edge functions
 * 
 * Provides in-memory rate limiting with configurable windows and limits.
 * For production, consider using Redis or a distributed store.
 */

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

// In-memory store for rate limiting (per Deno isolate)
// Note: This resets when the edge function cold starts
const rateLimitStore = new Map<string, RateLimitEntry>();

export interface RateLimitConfig {
  /** Maximum number of requests allowed in the window */
  maxRequests: number;
  /** Time window in seconds */
  windowSeconds: number;
  /** Key prefix for grouping rate limits (e.g., "ai-chat", "auth") */
  keyPrefix?: string;
}

export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Number of remaining requests in the current window */
  remaining: number;
  /** Unix timestamp when the rate limit resets */
  resetAt: number;
  /** Total limit for this window */
  limit: number;
  /** Retry-After header value in seconds (only set when blocked) */
  retryAfter?: number;
}

/**
 * Default rate limit configurations for different use cases
 */
export const RATE_LIMIT_PRESETS = {
  /** Strict limit for sensitive operations (auth, password reset) */
  STRICT: { maxRequests: 5, windowSeconds: 60 },
  /** Standard limit for API endpoints */
  STANDARD: { maxRequests: 30, windowSeconds: 60 },
  /** Relaxed limit for read-heavy endpoints */
  RELAXED: { maxRequests: 100, windowSeconds: 60 },
  /** Very strict for security-sensitive operations */
  SECURITY: { maxRequests: 3, windowSeconds: 300 },
  /** AI chat operations - moderate to prevent abuse */
  AI_CHAT: { maxRequests: 20, windowSeconds: 60 },
  /** Widget operations - higher limit for frontend */
  WIDGET: { maxRequests: 60, windowSeconds: 60 },
} as const;

/**
 * Generate a rate limit key from request identifiers
 */
export function generateRateLimitKey(
  identifiers: { ip?: string; userId?: string; sessionId?: string; custom?: string },
  prefix = ''
): string {
  const parts = [prefix];
  
  if (identifiers.custom) {
    parts.push(identifiers.custom);
  } else if (identifiers.userId) {
    parts.push(`user:${identifiers.userId}`);
  } else if (identifiers.sessionId) {
    parts.push(`session:${identifiers.sessionId}`);
  } else if (identifiers.ip) {
    parts.push(`ip:${identifiers.ip}`);
  } else {
    parts.push('anonymous');
  }
  
  return parts.filter(Boolean).join(':');
}

const IP_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]{2,45})$/i;

function asIp(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  return v && v.length <= 45 && IP_RE.test(v) ? v : null;
}

function envValue(name: string): string {
  try { return (Deno.env.get(name) ?? '').trim(); } catch { return ''; }
}

/**
 * Client IP as seen by trusted infrastructure.
 *
 * The left-most `x-forwarded-for` entry is whatever the caller typed, so it is
 * never used here. Resolution order:
 *  1. the header named in TRUSTED_IP_HEADER, when set (self-hosted setups),
 *  2. `cf-connecting-ip` (set by the CDN in front of the functions; it
 *     overwrites any value sent by the caller),
 *  3. `x-real-ip`,
 *  4. the `x-forwarded-for` entry added by the nearest trusted proxy:
 *     counted from the right, TRUSTED_PROXY_HOPS (default 1) hops in.
 */
export function getClientIP(req: Request): string {
  const custom = envValue('TRUSTED_IP_HEADER').toLowerCase();
  if (custom && custom !== 'x-forwarded-for') {
    return asIp(req.headers.get(custom)) ?? 'unknown';
  }

  if (!custom) {
    const cfIP = asIp(req.headers.get('cf-connecting-ip'));
    if (cfIP) return cfIP;

    const realIP = asIp(req.headers.get('x-real-ip'));
    if (realIP) return realIP;
  }

  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const chain = forwardedFor.split(',').map((part) => part.trim()).filter(Boolean);
    const hops = Math.max(1, Number.parseInt(envValue('TRUSTED_PROXY_HOPS') || '1', 10) || 1);
    const candidate = asIp(chain[Math.max(0, chain.length - hops)]);
    if (candidate) return candidate;
  }

  return 'unknown';
}

/**
 * The address the caller claims to have (left-most `x-forwarded-for`).
 * Spoofable: only ever use it as an additional bucket next to trusted keys.
 */
export function getClaimedClientIP(req: Request): string {
  const first = (req.headers.get('x-forwarded-for') ?? '').split(',')[0];
  return asIp(first) ?? getClientIP(req);
}

/**
 * Check rate limit for a given key
 */
export function checkRateLimit(key: string, config: RateLimitConfig): RateLimitResult {
  const now = Date.now();
  const windowMs = config.windowSeconds * 1000;
  const fullKey = config.keyPrefix ? `${config.keyPrefix}:${key}` : key;
  
  // Clean up expired entries periodically (every ~100 checks)
  if (Math.random() < 0.01) {
    cleanupExpiredEntries();
  }
  
  const existing = rateLimitStore.get(fullKey);
  
  if (!existing || now >= existing.resetAt) {
    // First request in window or window has expired
    const resetAt = now + windowMs;
    rateLimitStore.set(fullKey, { count: 1, resetAt });
    
    return {
      allowed: true,
      remaining: config.maxRequests - 1,
      resetAt,
      limit: config.maxRequests,
    };
  }
  
  // Within current window
  if (existing.count >= config.maxRequests) {
    const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      resetAt: existing.resetAt,
      limit: config.maxRequests,
      retryAfter,
    };
  }
  
  // Increment count
  existing.count++;
  rateLimitStore.set(fullKey, existing);
  
  return {
    allowed: true,
    remaining: config.maxRequests - existing.count,
    resetAt: existing.resetAt,
    limit: config.maxRequests,
  };
}

/**
 * Clean up expired rate limit entries
 */
function cleanupExpiredEntries(): void {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore.entries()) {
    if (now >= entry.resetAt) {
      rateLimitStore.delete(key);
    }
  }
}

/**
 * Create rate limit headers for the response
 */
export function createRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': result.limit.toString(),
    'X-RateLimit-Remaining': result.remaining.toString(),
    'X-RateLimit-Reset': Math.ceil(result.resetAt / 1000).toString(),
  };
  
  if (!result.allowed && result.retryAfter) {
    headers['Retry-After'] = result.retryAfter.toString();
  }
  
  return headers;
}

/**
 * Create a 429 Too Many Requests response
 */
export function rateLimitResponse(
  result: RateLimitResult,
  corsHeaders: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      error: 'Too many requests',
      message: `Rate limit exceeded. Please try again in ${result.retryAfter} seconds.`,
      retryAfter: result.retryAfter,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        ...createRateLimitHeaders(result),
        'Content-Type': 'application/json',
      },
    }
  );
}

/**
 * Convenience function to check rate limit and return early if exceeded
 * Returns null if allowed, or a Response if rate limited
 */
export function enforceRateLimit(
  req: Request,
  config: RateLimitConfig,
  corsHeaders: Record<string, string>,
  customKey?: string
): Response | null {
  const ip = getClientIP(req);
  const key = customKey || generateRateLimitKey({ ip }, config.keyPrefix);
  const result = checkRateLimit(key, config);
  
  if (!result.allowed) {
    console.warn(`[rate-limit] Blocked ${key} - ${result.retryAfter}s remaining`);
    return rateLimitResponse(result, corsHeaders);
  }
  
  return null;
}

export interface RateLimitRule {
  /** Bucket key; rules with an empty key are skipped. */
  key: string | null | undefined;
  config: RateLimitConfig;
}

/**
 * Enforce several independent buckets at once (for example "per target email"
 * and "per network address"). The request is refused as soon as one bucket is
 * full, so rotating a spoofable header does not help when another bucket is
 * keyed on something the caller cannot change.
 */
export function enforceRateLimits(
  rules: RateLimitRule[],
  corsHeaders: Record<string, string>,
): Response | null {
  for (const rule of rules) {
    if (!rule.key) continue;
    const result = checkRateLimit(rule.key, rule.config);
    if (!result.allowed) {
      console.warn(`[rate-limit] Blocked ${rule.key.slice(0, 60)} - ${result.retryAfter}s remaining`);
      return rateLimitResponse(result, corsHeaders);
    }
  }
  return null;
}

/** Multiplies a preset for coarse per-network ceilings that sit above per-identity limits. */
export function scaleRateLimit(config: RateLimitConfig, factor: number): RateLimitConfig {
  return { ...config, maxRequests: Math.max(1, Math.round(config.maxRequests * factor)) };
}
