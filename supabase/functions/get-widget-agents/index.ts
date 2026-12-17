import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Support both GET (query params) and POST (body)
    let widgetId: string | null = null;
    
    if (req.method === 'GET') {
      const url = new URL(req.url);
      widgetId = url.searchParams.get('widgetId');
    } else {
      const body = await req.json();
      widgetId = body.widgetId;
    }

    if (!widgetId) {
      return corsErrorResponse('Missing widgetId parameter', 400, adminCorsHeaders);
    }

    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => console.warn(`[get-widget-agents] ${message}`, context),
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    const bearerToken = `Bearer ${authResult.token}`;

    // ===== AUTHORIZATION CHECK =====
    // User must own widget, be an agent, or be assigned to widget
    const { data: ownedWidget } = await supabase
      .from('widget_configurations')
      .select('id')
      .eq('id', widgetId)
      .eq('owner_user_id', user.id)
      .maybeSingle();

    const { data: agentRecord } = await supabase
      .from('support_agents')
      .select('id')
      .eq('widget_id', widgetId)
      .eq('user_id', user.id)
      .maybeSingle();

    const { data: assignmentRecord } = await supabase
      .from('user_widget_assignments')
      .select('id')
      .eq('widget_id', widgetId)
      .eq('user_id', user.id)
      .maybeSingle();

    // Check if user is admin
    const { data: adminRole } = await supabase
      .from('user_roles')
      .select('id')
      .eq('user_id', user.id)
      .eq('role', 'admin')
      .maybeSingle();

    const hasAccess = ownedWidget || agentRecord || assignmentRecord || adminRole;

    if (!hasAccess) {
      console.error('[get-widget-agents] User has no access to widget:', widgetId);
      return corsErrorResponse('Access denied to widget', 403, adminCorsHeaders);
    }

    console.log('[get-widget-agents] Fetching agents for widget:', widgetId, 'by user:', user.id);

    // Determine if user is widget owner or admin (can see full email addresses)
    const isWidgetOwner = !!ownedWidget;
    const isAdmin = !!adminRole;
    const canSeeFullEmails = isWidgetOwner || isAdmin;

    console.log('[get-widget-agents] Access level:', { isWidgetOwner, isAdmin, canSeeFullEmails });

    // Fetch support agents for this widget
    const { data: agents, error: agentsError } = await supabase
      .from('support_agents')
      .select('id, user_id, name, email, created_at')
      .eq('widget_id', widgetId)
      .order('name', { ascending: true });

    if (agentsError) {
      console.error('[get-widget-agents] Error fetching agents:', agentsError);
      throw agentsError;
    }

    // Also fetch widget owner and assigned users
    const { data: widget, error: widgetError } = await supabase
      .from('widget_configurations')
      .select('owner_user_id')
      .eq('id', widgetId)
      .single();

    if (widgetError) {
      console.error('[get-widget-agents] Error fetching widget:', widgetError);
    }

    // Fetch user_widget_assignments for this widget
    const { data: assignments, error: assignmentsError } = await supabase
      .from('user_widget_assignments')
      .select('user_id')
      .eq('widget_id', widgetId);

    if (assignmentsError) {
      console.error('[get-widget-agents] Error fetching assignments:', assignmentsError);
    }

    // Collect all user IDs that can be assigned tickets
    const userIds = new Set<string>();
    
    // Add widget owner
    if (widget?.owner_user_id) {
      userIds.add(widget.owner_user_id);
    }
    
    // Add assigned users
    assignments?.forEach(a => userIds.add(a.user_id));
    
    // Add support agents
    agents?.forEach(a => userIds.add(a.user_id));

    // Fetch user emails for all these users
    const userIdsArray = Array.from(userIds);
    const assignableAgents: { user_id: string; name: string; email?: string }[] = [];

    // Get emails from auth.users via edge function - forward auth header for authorization
    if (userIdsArray.length > 0) {
      const { data: emailsData, error: emailsError } = await supabase.functions.invoke('get-user-emails-batch', {
        body: { userIds: userIdsArray, widgetId },
        headers: { Authorization: bearerToken }
      });

      if (emailsError) {
        console.error('[get-widget-agents] Error fetching emails:', emailsError);
      }

      const emailMap = emailsData?.emails || {};

      // Build the final list - SECURITY: Only expose emails to widget owners/admins
      for (const userId of userIdsArray) {
        // Check if this user is a support agent with a name
        const agent = agents?.find(a => a.user_id === userId);
        const fullEmail = emailMap[userId] || agent?.email || 'Unknown';
        const name = agent?.name || fullEmail.split('@')[0] || 'Unknown';
        
        // SECURITY FIX: Only include email if user is owner/admin OR it's the user's own record
        const isSelf = userId === user.id;
        
        if (canSeeFullEmails || isSelf) {
          assignableAgents.push({
            user_id: userId,
            name,
            email: fullEmail
          });
        } else {
          // For regular agents viewing team members, only show name (no email)
          assignableAgents.push({
            user_id: userId,
            name
            // email is intentionally omitted for privacy
          });
        }
      }
    }

    console.log('[get-widget-agents] Found', assignableAgents.length, 'assignable agents');

    return corsResponse({ agents: assignableAgents }, { status: 200 }, adminCorsHeaders);
  } catch (error) {
    console.error('[get-widget-agents] Error:', error);
    return corsErrorResponse(String(error), 500, adminCorsHeaders);
  }
});
