/**
 * Shared CORS configuration for all edge functions
 * 
 * Security improvements:
 * - Explicit allowed methods
 * - Explicit allowed headers with visitor session support
 * - Cache preflight responses for 24 hours
 * - Credentials support when needed
 * - Rate limiting support (see rate-limit.ts for full implementation)
 */

// Re-export rate limiting utilities for convenience
export { 
  checkRateLimit, 
  enforceRateLimit, 
  rateLimitResponse,
  createRateLimitHeaders,
  generateRateLimitKey,
  getClientIP,
  getClaimedClientIP,
  enforceRateLimits,
  scaleRateLimit,
  RATE_LIMIT_PRESETS,
  type RateLimitConfig,
  type RateLimitRule,
  type RateLimitResult,
} from "./rate-limit.ts";

// Standard CORS headers for public widget endpoints
export const widgetCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-visitor-session-token, x-visitor-session-id",
  "Access-Control-Max-Age": "86400", // Cache preflight for 24 hours
};

// Backward compatibility alias
export const corsHeaders = widgetCorsHeaders;

// CORS headers for admin/authenticated endpoints
export const adminCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

// Helper to handle OPTIONS preflight requests
export function handleCorsPreflightRequest(headers = widgetCorsHeaders): Response {
  return new Response(null, { headers });
}

// Helper to add CORS headers to a response
export function corsResponse(
  body: string | object | null, 
  init: ResponseInit = {},
  headers = widgetCorsHeaders
): Response {
  const responseBody = typeof body === 'object' && body !== null 
    ? JSON.stringify(body) 
    : body;
  
  return new Response(responseBody, {
    ...init,
    headers: {
      ...headers,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

// Helper to create error response with CORS headers
export function corsErrorResponse(
  error: string | Error,
  status: number = 400,
  headers = widgetCorsHeaders
): Response {
  const message = error instanceof Error ? error.message : error;
  return corsResponse({ error: message }, { status }, headers);
}
