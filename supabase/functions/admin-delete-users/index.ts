import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";

function validateUserIds(userIds: unknown): userIds is string[] {
  return Array.isArray(userIds) && 
         userIds.length > 0 && 
         userIds.length <= 100 && // Reasonable batch limit
         userIds.every((id: unknown) => typeof id === 'string' && id.length > 0);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `admin-delete-users:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { userIds } = await req.json();

    if (!validateUserIds(userIds)) {
      return corsErrorResponse('Invalid userIds array. Must be non-empty array of strings with max 100 items.', 400, adminCorsHeaders);
    }

    console.log('[admin-delete-users] Processing batch delete request');

    // Create admin client with service role key
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    const authResult = await requireAdminAuth(req, {
      supabaseClient: supabaseAdmin,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[admin-delete-users] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;
    console.log('[admin-delete-users] Admin authenticated:', adminUser.id);

    // Prevent admin from deleting themselves
    if (userIds.includes(adminUser.id)) {
      return corsErrorResponse('You cannot delete your own account', 400, adminCorsHeaders);
    }

    const deletedUsers: string[] = [];
    const failedUsers: { userId: string; error: string }[] = [];

    for (const userId of userIds) {
      try {
        // Delete user from auth (this will cascade to related tables via RLS/triggers)
        const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);

        if (deleteError) {
          console.error('[admin-delete-users] Failed to delete user:', { error: deleteError.message });
          failedUsers.push({ userId, error: deleteError.message });
        } else {
          console.log('[admin-delete-users] Successfully deleted user');
          deletedUsers.push(userId);
          
          // Log the action in audit trail (redact sensitive info)
          await supabaseAdmin
            .from('admin_audit_log')
            .insert({
              admin_user_id: adminUser.id,
              action_type: 'DELETE_USER',
              action_description: 'Deleted user',
              target_table: 'auth.users',
              target_id: userId,
              metadata: { deleted_user_id: userId },
            });
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        console.error('[admin-delete-users] Error deleting user:', { error: errorMessage });
        failedUsers.push({ userId, error: errorMessage });
      }
    }

    return corsResponse({ 
      success: true,
      deletedCount: deletedUsers.length,
      deletedUsers,
      failedCount: failedUsers.length,
      failedUsers
    }, {}, adminCorsHeaders);

  } catch (error) {
    console.error('[admin-delete-users] Error:', { error: error instanceof Error ? error.message : 'Unknown error' });
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    return corsErrorResponse(errorMessage, 400, adminCorsHeaders);
  }
});
