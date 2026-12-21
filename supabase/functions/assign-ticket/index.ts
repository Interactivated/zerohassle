import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    
    // Create service role client for operations
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey);
    
    // Authenticate the request
    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      console.error('[assign-ticket] No authorization header provided');
      return corsErrorResponse('Unauthorized - authentication required', 401, adminCorsHeaders);
    }

    const token = authHeader.replace('Bearer ', '');
    
    // Create user-scoped client to verify JWT
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } }
    });
    
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user) {
      console.error('[assign-ticket] Invalid token:', authError?.message);
      return corsErrorResponse('Unauthorized - invalid token', 401, adminCorsHeaders);
    }

    console.log('[assign-ticket] Authenticated user:', user.id);

    const { ticketId, agentUserId, agentName, agentEmail, sendNotification = true } = await req.json();

    if (!ticketId) {
      return corsErrorResponse('Missing ticketId', 400, adminCorsHeaders);
    }

    // Get ticket details with widget info for authorization
    const { data: ticket, error: ticketError } = await serviceClient
      .from('support_tickets')
      .select('*, widget_id')
      .eq('id', ticketId)
      .single();

    if (ticketError) {
      console.error('[assign-ticket] Error fetching ticket:', ticketError);
      return corsErrorResponse('Ticket not found', 404, adminCorsHeaders);
    }

    // Verify user has permission for this widget (owner, agent, or assigned user)
    const widgetId = ticket.widget_id;
    
    // Check if user is admin
    const { data: isAdmin } = await serviceClient.rpc('is_admin', { _user_id: user.id });
    
    // Check if user owns the widget
    const { data: isOwner } = await serviceClient.rpc('user_owns_widget', { 
      _user_id: user.id, 
      _widget_id: widgetId 
    });
    
    // Check if user is an agent for the widget
    const { data: isAgent } = await serviceClient.rpc('user_is_agent_for_widget', { 
      _user_id: user.id, 
      _widget_id: widgetId 
    });
    
    // Check if user is assigned to the widget
    const { data: isAssigned } = await serviceClient.rpc('user_is_assigned_to_widget', { 
      _user_id: user.id, 
      _widget_id: widgetId 
    });

    if (!isAdmin && !isOwner && !isAgent && !isAssigned) {
      console.error('[assign-ticket] User not authorized for widget:', { userId: user.id, widgetId });
      return corsErrorResponse('Forbidden - not authorized for this widget', 403, adminCorsHeaders);
    }

    console.log('[assign-ticket] Authorization passed:', { isAdmin, isOwner, isAgent, isAssigned });

    // Update the ticket with assigned agent info
    const updateData: Record<string, unknown> = {
      assigned_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (agentUserId) {
      updateData.assigned_agent_id = agentUserId;
    } else if (agentUserId === null) {
      // Explicitly unassign
      updateData.assigned_agent_id = null;
      updateData.assigned_agent_name = null;
      updateData.assigned_at = null;
    }

    if (agentName !== undefined) {
      updateData.assigned_agent_name = agentName;
    }

    const { error: updateError } = await serviceClient
      .from('support_tickets')
      .update(updateData)
      .eq('id', ticketId);

    if (updateError) {
      console.error('Error updating ticket:', updateError);
      throw updateError;
    }

    console.log('[assign-ticket] Updated ticket with agent:', updateData);

    // Send notification email to the assigned agent if email provided and notification enabled
    if (sendNotification && agentEmail) {
      try {
        await resend.emails.send({
          from: 'Support System <noreply@zerohassle.ai>',
          to: [agentEmail],
          subject: `Ticket Assigned: ${ticket.ticket_number} - ${ticket.subject}`,
          html: `
            <h2>New Ticket Assignment</h2>
            <p>You have been assigned a support ticket:</p>
            <ul>
              <li><strong>Ticket Number:</strong> ${ticket.ticket_number}</li>
              <li><strong>Subject:</strong> ${ticket.subject}</li>
              <li><strong>Priority:</strong> ${ticket.priority.toUpperCase()}</li>
              <li><strong>Status:</strong> ${ticket.status.replace('_', ' ').toUpperCase()}</li>
            </ul>
            <p><strong>Description:</strong></p>
            <p>${ticket.description}</p>
            <hr/>
            <p>Please log in to the support dashboard to view and respond to this ticket.</p>
          `,
        });
        console.log('[assign-ticket] Sent notification email to:', agentEmail);
      } catch (emailError) {
        console.error('[assign-ticket] Failed to send email notification:', emailError);
        // Don't fail the whole request if email fails
      }
    }

    return corsResponse({ success: true, ticket: { ...ticket, ...updateData } }, { status: 200 }, adminCorsHeaders);
  } catch (error) {
    console.error('Error in assign-ticket:', error);
    return corsErrorResponse(String(error), 500, adminCorsHeaders);
  }
});
