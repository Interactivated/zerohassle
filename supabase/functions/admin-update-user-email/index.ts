import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 255;
}

function validateUserId(userId: unknown): userId is string {
  return typeof userId === 'string' && userId.length > 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `admin-update-user-email:${clientIP}`;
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
        console.warn('[admin-update-user-email] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;
    console.log('[admin-update-user-email] Admin authenticated:', adminUser.id);

    const { userId, newEmail } = await req.json();

    if (!validateUserId(userId)) {
      return corsErrorResponse('Invalid user ID', 400, adminCorsHeaders);
    }

    if (!validateEmail(newEmail)) {
      return corsErrorResponse('Invalid email format', 400, adminCorsHeaders);
    }

    const sanitizedEmail = sanitizePlainText(newEmail, 255);

    // Update user email with admin privileges
    const { data, error } = await supabase.auth.admin.updateUserById(userId, {
      email: sanitizedEmail,
      email_confirm: true,
    });

    if (error) {
      throw error;
    }

    // Log the action in audit trail (redact sensitive info)
    const { error: auditError } = await supabase
      .from('admin_audit_log')
      .insert({
        admin_user_id: adminUser.id,
        action_type: 'UPDATE_EMAIL',
        action_description: 'Updated user email',
        target_table: 'auth.users',
        target_id: userId,
        metadata: { user_id: userId },
      });

    if (auditError) {
      console.error('[admin-update-user-email] Error logging audit:', { error: auditError.message });
    }

    return corsResponse({ success: true, email: data.user.email }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[admin-update-user-email] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    return corsErrorResponse(errorMessage, 400, adminCorsHeaders);
  }
});
