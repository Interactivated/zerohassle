import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { verifyUserWidgetAccess } from "../_shared/security.ts";
import { normalizeUserIds, restrictToMembers, widgetMemberIds } from "./members.ts";

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status });

    // Another edge function (service role key) is trusted like an administrator.
    const isInternal = await isInternalServiceRequest(req);
    let callerId: string | null = null;
    if (!isInternal) {
      const auth = await requireAuth(req, { supabaseClient: supabaseAdmin, corsHeaders: adminCorsHeaders });
      if ('response' in auth) return auth.response;
      callerId = auth.user.id;
    }

    const { userIds: rawUserIds, widgetId } = await req.json();
    const requestedIds = normalizeUserIds(rawUserIds);
    if (!requestedIds) return json({ error: 'userIds array is required' }, 400);

    let isAdmin = isInternal;
    if (callerId) {
      const { data: adminRole } = await supabaseAdmin
        .from('user_roles').select('id').eq('user_id', callerId).eq('role', 'admin').maybeSingle();
      isAdmin = !!adminRole;
    }

    // Non-admins: must belong to the widget, and only get the emails of the
    // people who belong to that same widget.
    let userIds = requestedIds;
    if (!isAdmin) {
      if (!widgetId || typeof widgetId !== 'string') {
        return json({ error: 'widgetId required for authorization' }, 400);
      }
      if (!callerId || !(await verifyUserWidgetAccess(supabaseAdmin, callerId, widgetId))) {
        return json({ error: 'Forbidden' }, 403);
      }
      userIds = restrictToMembers(requestedIds, await widgetMemberIds(supabaseAdmin, widgetId));
    }

    const emailMap: Record<string, string> = {};
    if (userIds.length === 0) {
      for (const userId of requestedIds) emailMap[userId] = 'Unknown';
      return json({ emails: emailMap }, 200);
    }

    const { data: { users }, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;

    for (const authUser of users || []) {
      if (userIds.includes(authUser.id)) {
        emailMap[authUser.id] = authUser.email || 'Unknown';
      }
    }
    for (const userId of requestedIds) {
      if (!emailMap[userId]) emailMap[userId] = 'Unknown';
    }

    return new Response(JSON.stringify({ emails: emailMap }), 
      { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 200 });

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), 
      { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 400 });
  }
});
