import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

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

    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Authentication required' }), 
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 401 });
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid authentication' }), 
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 401 });
    }

    const { userIds, widgetId } = await req.json();

    if (!userIds || !Array.isArray(userIds)) {
      throw new Error('userIds array is required');
    }

    const { data: adminRole } = await supabaseAdmin
      .from('user_roles').select('id').eq('user_id', user.id).eq('role', 'admin').maybeSingle();

    const isAdmin = !!adminRole;

    if (!isAdmin && !widgetId) {
      return new Response(JSON.stringify({ error: 'widgetId required for authorization' }), 
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 400 });
    }

    const { data: { users }, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;

    const emailMap: Record<string, string> = {};
    for (const authUser of users || []) {
      if (userIds.includes(authUser.id)) {
        emailMap[authUser.id] = authUser.email || 'Unknown';
      }
    }
    for (const userId of userIds) {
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
