import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { widgetCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Support both GET (query params) and POST (body)
    let conversationId: string | null = null;
    let widgetId: string | null = null;
    let visitorEmail: string | null = null;
    let visitorSessionId: string | null = null;

    if (req.method === 'GET') {
      const url = new URL(req.url);
      conversationId = url.searchParams.get('conversationId');
      widgetId = url.searchParams.get('widgetId');
      visitorEmail = url.searchParams.get('visitorEmail');
      visitorSessionId = url.searchParams.get('visitorSessionId');
    } else {
      try {
        const body = await req.json();
        conversationId = body.conversationId || null;
        widgetId = body.widgetId || null;
        visitorEmail = body.visitorEmail || null;
        visitorSessionId = body.visitorSessionId || null;
      } catch {
        // Empty body is ok
      }
    }

    console.log('[get-support-tickets] Params:', { conversationId, widgetId, visitorEmail, visitorSessionId });

    const authResult = await requireAuth(req, {
      supabaseClient: supabase,
      corsHeaders: widgetCorsHeaders,
      logger: (message, context) => console.warn(`[get-support-tickets] ${message}`, context),
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const authenticatedUserId = authResult.user.id;
    console.log('[get-support-tickets] Authenticated user:', authenticatedUserId);

    let query = supabase
      .from('support_tickets')
      .select('*')
      .order('created_at', { ascending: false });

    if (authenticatedUserId) {
      const { data: isAdmin } = await supabase.rpc('has_role', { 
        _user_id: authenticatedUserId, 
        _role: 'admin' 
      });

      if (isAdmin) {
        if (widgetId) query = query.eq('widget_id', widgetId);
        if (conversationId) query = query.eq('conversation_id', conversationId);
      } else {
        const [ownedResult, agentResult, assignedResult] = await Promise.all([
          supabase.from('widget_configurations').select('id').eq('owner_user_id', authenticatedUserId),
          supabase.from('support_agents').select('widget_id').eq('user_id', authenticatedUserId),
          supabase.from('user_widget_assignments').select('widget_id').eq('user_id', authenticatedUserId)
        ]);

        const accessibleWidgetIds = new Set<string>();
        ownedResult.data?.forEach(w => accessibleWidgetIds.add(w.id));
        agentResult.data?.forEach(w => accessibleWidgetIds.add(w.widget_id));
        assignedResult.data?.forEach(w => accessibleWidgetIds.add(w.widget_id));

        if (widgetId) {
          if (!accessibleWidgetIds.has(widgetId)) {
            return corsErrorResponse('Unauthorized - no access to this widget', 403, widgetCorsHeaders);
          }
          query = query.eq('widget_id', widgetId);
        } else {
          if (accessibleWidgetIds.size === 0) {
            return corsResponse({ tickets: [] }, { status: 200 }, widgetCorsHeaders);
          }
          query = query.in('widget_id', Array.from(accessibleWidgetIds));
        }

        if (conversationId) query = query.eq('conversation_id', conversationId);
      }
    }

    const { data: tickets, error } = await query;

    if (error) {
      console.error('Error fetching tickets:', error);
      return corsErrorResponse('Failed to fetch tickets', 500, widgetCorsHeaders);
    }

    return corsResponse({ tickets }, { status: 200 }, widgetCorsHeaders);
  } catch (error) {
    console.error('Error in get-support-tickets:', error);
    return corsErrorResponse(String(error), 500, widgetCorsHeaders);
  }
});
