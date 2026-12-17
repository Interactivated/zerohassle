import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { validateVisitorSession, parseSignedToken, verifyVisitorSession } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey);

    // Support both GET (query params) and POST (body)
    let ticketId: string | null = null;
    
    if (req.method === 'GET') {
      const url = new URL(req.url);
      ticketId = url.searchParams.get('ticketId');
    } else {
      const body = await req.json();
      ticketId = body.ticketId;
    }

    if (!ticketId) {
      return new Response(
        JSON.stringify({ error: 'Missing ticketId parameter' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[get-ticket-detail] Fetching ticket:', ticketId);

    // Fetch ticket first to check authorization
    const { data: ticket, error: ticketError } = await serviceClient
      .from('support_tickets')
      .select('*, widget_id, visitor_session_id')
      .eq('id', ticketId)
      .maybeSingle();

    if (ticketError) {
      console.error('[get-ticket-detail] Error fetching ticket:', ticketError);
      return new Response(
        JSON.stringify({ error: 'Failed to fetch ticket' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!ticket) {
      return new Response(
        JSON.stringify({ error: 'Ticket not found' }),
        { status: 404, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check for authenticated user first
    const authHeader = req.headers.get('authorization');
    let isAuthorized = false;
    let authMethod = 'none';

    console.log('[get-ticket-detail] Auth header present:', !!authHeader);

    if (authHeader) {
      const token = authHeader.replace('Bearer ', '');
      console.log('[get-ticket-detail] Token length:', token?.length);
      
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } }
      });
      
      // IMPORTANT: getUser() in edge/runtime has no persisted session; pass the JWT explicitly
      const { data: { user }, error: authError } = await userClient.auth.getUser(token);
      
      console.log('[get-ticket-detail] Auth check result:', { 
        hasUser: !!user, 
        userId: user?.id, 
        authError: authError?.message 
      });
      
      if (user && !authError) {
        // Check if user has permission for this widget
        const widgetId = ticket.widget_id;
        
        console.log('[get-ticket-detail] Checking permissions for user:', user.id, 'widget:', widgetId);
        
        // Check various permission levels
        const { data: isAdmin, error: adminError } = await serviceClient.rpc('is_admin', { _user_id: user.id });
        const { data: isOwner, error: ownerError } = await serviceClient.rpc('user_owns_widget', { 
          _user_id: user.id, 
          _widget_id: widgetId 
        });
        const { data: isAgent, error: agentError } = await serviceClient.rpc('user_is_agent_for_widget', { 
          _user_id: user.id, 
          _widget_id: widgetId 
        });
        const { data: isAssigned, error: assignedError } = await serviceClient.rpc('user_is_assigned_to_widget', { 
          _user_id: user.id, 
          _widget_id: widgetId 
        });

        console.log('[get-ticket-detail] Permission check results:', { 
          isAdmin, adminError: adminError?.message,
          isOwner, ownerError: ownerError?.message,
          isAgent, agentError: agentError?.message,
          isAssigned, assignedError: assignedError?.message
        });

        if (isAdmin === true || isOwner === true || isAgent === true || isAssigned === true) {
          isAuthorized = true;
          authMethod = 'jwt';
          console.log('[get-ticket-detail] Authorized via JWT:', { userId: user.id, isAdmin, isOwner, isAgent, isAssigned });
        }
      }
    }

    // If not authenticated via JWT, check for visitor session
    if (!isAuthorized) {
      const visitorSessionId = await validateVisitorSession(req);
      
      if (visitorSessionId && ticket.visitor_session_id === visitorSessionId) {
        isAuthorized = true;
        authMethod = 'visitor_session';
        console.log('[get-ticket-detail] Authorized via visitor session:', visitorSessionId);
      }
    }

    // If still not authorized, check for recently verified OTP for this ticket's email
    // This handles cases where user verified via OTP but has a different session ID
    if (!isAuthorized && ticket.visitor_email) {
      // Allow 30 minutes after OTP verification for browsing tickets
      const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      
      const { data: verifiedOtp } = await serviceClient
        .from('ticket_access_otps')
        .select('id')
        .eq('email', ticket.visitor_email.toLowerCase())
        .eq('widget_id', ticket.widget_id)
        .eq('verified', true)
        .gt('used_at', thirtyMinutesAgo)
        .limit(1)
        .maybeSingle();
      
      if (verifiedOtp) {
        isAuthorized = true;
        authMethod = 'otp_verified';
        console.log('[get-ticket-detail] Authorized via recently verified OTP for email:', ticket.visitor_email);
      }
    }

    if (!isAuthorized) {
      console.error('[get-ticket-detail] Unauthorized access attempt for ticket:', ticketId);
      return new Response(
        JSON.stringify({ error: 'Unauthorized - you do not have access to this ticket' }),
        { status: 403, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[get-ticket-detail] Access granted via:', authMethod);

    // If there's an assigned agent, try to get their email from auth
    let assignedAgentEmail = null;
    if (ticket.assigned_agent_id) {
      try {
        const { data: emailData } = await serviceClient.functions.invoke('get-user-email', {
          body: { userId: ticket.assigned_agent_id, widgetId: ticket.widget_id }
        });
        assignedAgentEmail = emailData?.email || null;
      } catch (emailError) {
        console.error('[get-ticket-detail] Error fetching assigned agent email:', emailError);
      }
    }

    // Fetch messages for this ticket
    const { data: messages, error: messagesError } = await serviceClient
      .from('ticket_messages')
      .select('id, content, sender_type, sender_name, sender_email, created_at, attachment_url, attachment_name, attachment_type, attachment_size')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });

    if (messagesError) {
      console.error('[get-ticket-detail] Error fetching messages:', messagesError);
      // Don't fail the whole request, just return empty messages
    }

    console.log('[get-ticket-detail] Found ticket:', ticket.ticket_number, 'with', messages?.length || 0, 'messages');

    return new Response(
      JSON.stringify({ 
        ticket: {
          ...ticket,
          assigned_agent_email: assignedAgentEmail
        }, 
        messages: messages || [] 
      }),
      { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[get-ticket-detail] Error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
