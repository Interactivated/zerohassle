// Using Deno.serve; removed std/http import
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    // Create admin client with service role key
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    // ===== AUTHENTICATION CHECK =====
    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      console.error('[get-user-email] No authorization header');
      return new Response(
        JSON.stringify({ error: 'Authentication required' }),
        { 
          headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
          status: 401 
        }
      );
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user: callerUser }, error: authError } = await supabaseAdmin.auth.getUser(token);
    
    if (authError || !callerUser) {
      console.error('[get-user-email] Invalid token:', authError?.message);
      return new Response(
        JSON.stringify({ error: 'Invalid authentication' }),
        { 
          headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
          status: 401 
        }
      );
    }

    console.log('[get-user-email] Authenticated caller:', callerUser.id);

    const { userId, widgetId } = await req.json();

    if (!userId) {
      throw new Error('userId is required');
    }

    // ===== AUTHORIZATION CHECK =====
    // Check if caller is admin
    const { data: adminRole } = await supabaseAdmin
      .from('user_roles')
      .select('id')
      .eq('user_id', callerUser.id)
      .eq('role', 'admin')
      .maybeSingle();

    const isAdmin = !!adminRole;

    if (!isAdmin) {
      // Non-admin: must provide widgetId and have access to that widget
      if (!widgetId) {
        console.error('[get-user-email] Non-admin user must provide widgetId');
        return new Response(
          JSON.stringify({ error: 'widgetId required for authorization' }),
          { 
            headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
            status: 400 
          }
        );
      }

      // Check if caller owns the widget
      const { data: ownedWidget } = await supabaseAdmin
        .from('widget_configurations')
        .select('id')
        .eq('id', widgetId)
        .eq('owner_user_id', callerUser.id)
        .maybeSingle();

      // Check if caller is agent on widget
      const { data: agentRecord } = await supabaseAdmin
        .from('support_agents')
        .select('id')
        .eq('widget_id', widgetId)
        .eq('user_id', callerUser.id)
        .maybeSingle();

      // Check if caller is assigned to widget
      const { data: assignmentRecord } = await supabaseAdmin
        .from('user_widget_assignments')
        .select('id')
        .eq('widget_id', widgetId)
        .eq('user_id', callerUser.id)
        .maybeSingle();

      const hasWidgetAccess = ownedWidget || agentRecord || assignmentRecord;

      if (!hasWidgetAccess) {
        console.error('[get-user-email] Caller has no access to widget:', widgetId);
        return new Response(
          JSON.stringify({ error: 'Access denied to widget' }),
          { 
            headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
            status: 403 
          }
        );
      }

      // Verify the requested userId is associated with this widget
      const { data: widgetOwner } = await supabaseAdmin
        .from('widget_configurations')
        .select('owner_user_id')
        .eq('id', widgetId)
        .single();

      const { data: widgetAgents } = await supabaseAdmin
        .from('support_agents')
        .select('user_id')
        .eq('widget_id', widgetId);

      const { data: widgetAssignments } = await supabaseAdmin
        .from('user_widget_assignments')
        .select('user_id')
        .eq('widget_id', widgetId);

      const allowedUserIds = new Set<string>();
      if (widgetOwner?.owner_user_id) allowedUserIds.add(widgetOwner.owner_user_id);
      widgetAgents?.forEach(a => allowedUserIds.add(a.user_id));
      widgetAssignments?.forEach(a => allowedUserIds.add(a.user_id));

      if (!allowedUserIds.has(userId)) {
        console.error('[get-user-email] Requested userId not associated with widget');
        return new Response(
          JSON.stringify({ email: null }),
          { 
            headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
            status: 200 
          }
        );
      }
    }

    // Get user by ID
    const { data: userData, error } = await supabaseAdmin.auth.admin.getUserById(userId);

    if (error) throw error;

    console.log('[get-user-email] Returning email for user:', userId);

    return new Response(
      JSON.stringify({ 
        email: userData.user?.email || null,
      }),
      { 
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
        status: 200 
      }
    );

  } catch (error) {
    console.error('[get-user-email] Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { 
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
        status: 400 
      }
    );
  }
});
