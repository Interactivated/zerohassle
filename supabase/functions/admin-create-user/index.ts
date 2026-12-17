import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 255;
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
  const rateLimitKey = `admin-create-user:${clientIP}`;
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
        console.warn('[admin-create-user] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;
    console.log('[admin-create-user] Admin authenticated:', adminUser.id);

    const { email, password } = await req.json();

    if (!email || !password) {
      return corsErrorResponse('Email and password are required', 400, adminCorsHeaders);
    }

    if (!validateEmail(email)) {
      return corsErrorResponse('Invalid email format', 400, adminCorsHeaders);
    }

    if (!validatePassword(password)) {
      return corsErrorResponse('Password must be between 8 and 128 characters', 400, adminCorsHeaders);
    }

    const sanitizedEmail = sanitizePlainText(email, 255);
    const sanitizedPassword = password; // Passwords should not be sanitized beyond length checks

    // Create user with admin privileges
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email: sanitizedEmail,
      password: sanitizedPassword,
      email_confirm: true,
    });

    if (createError) {
      throw createError;
    }

    // Create subscription for new user
    const { error: subError } = await supabase
      .from('subscriptions')
      .insert({
        user_id: newUser.user.id,
        plan_type: 'free',
        widget_limit: 1,
        status: 'active',
      });

    if (subError) {
      console.error('[admin-create-user] Error creating subscription:', { error: subError.message });
    }

    // Log the action in audit trail (redact sensitive info)
    const { error: auditError } = await supabase
      .from('admin_audit_log')
      .insert({
        admin_user_id: adminUser.id,
        action_type: 'CREATE_USER',
        action_description: 'Created new user',
        target_table: 'subscriptions',
        target_id: newUser.user.id,
        metadata: { created_user_id: newUser.user.id },
      });

    if (auditError) {
      console.error('[admin-create-user] Error logging audit:', { error: auditError.message });
    }

    return corsResponse({ 
      success: true, 
      user_id: newUser.user.id,
      email: newUser.user.email 
    }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[admin-create-user] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    return corsErrorResponse(errorMessage, 400, adminCorsHeaders);
  }
});
