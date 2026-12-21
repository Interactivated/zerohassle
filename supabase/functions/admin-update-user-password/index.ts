import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";

function validateUserId(userId: unknown): userId is string {
  return typeof userId === 'string' && userId.length > 0;
}

function validatePassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `admin-update-user-password:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const authResult = await requireAdminAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[admin-update-user-password] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;
    console.log('[admin-update-user-password] Admin authenticated:', adminUser.id);

    const { userId, newPassword } = await req.json();

    if (!validateUserId(userId)) {
      return corsErrorResponse('Invalid user ID', 400, adminCorsHeaders);
    }

    if (!validatePassword(newPassword)) {
      return corsErrorResponse('Password must be between 8 and 128 characters', 400, adminCorsHeaders);
    }

    const sanitizedPassword = newPassword; // Passwords should not be sanitized beyond length checks

    // Update user password with admin privileges
    const { error } = await supabase.auth.admin.updateUserById(userId, {
      password: sanitizedPassword,
    });

    if (error) {
      throw error;
    }

    // Log the action in audit trail (redact sensitive info)
    const { error: auditError } = await supabase
      .from('admin_audit_log')
      .insert({
        admin_user_id: adminUser.id,
        action_type: 'UPDATE_PASSWORD',
        action_description: 'Updated user password',
        target_table: 'auth.users',
        target_id: userId,
        metadata: { user_id: userId },
      });

    if (auditError) {
      console.error('[admin-update-user-password] Error logging audit:', { error: auditError.message });
    }

    return corsResponse({ success: true }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[admin-update-user-password] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    return corsErrorResponse(errorMessage, 400, adminCorsHeaders);
  }
});
