import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireAuth } from "../_shared/auth.ts";
import { errorMessage } from "../_shared/errors.ts";
import { isPlatformAdmin, verifyUserWidgetAccess } from "../_shared/security.ts";
import { internalAuthHeaders } from "../_shared/internal-auth.ts";
import { isUuid, validateTicketUpdate } from "./validate.ts";

interface UpdateTicketRequest {
  ticketId: string;
  status?: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  notes?: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (ticket updates are sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `update-support-ticket:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    console.log('[update-support-ticket] Function started');
    
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    
    // Use centralized authentication
    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
    });

    const authResult = await requireAuth(req, {
      supabaseClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[update-support-ticket] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    console.log('[update-support-ticket] User authenticated:', user.id);
    
    // Create service client for database operations
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey);

    const requestBody = await req.json();
    const { ticketId, status, priority, notes }: UpdateTicketRequest = requestBody;

    console.log('[update-support-ticket] Request body:', JSON.stringify({ ticketId, status, priority, hasNotes: notes !== undefined }));

    if (!ticketId || !isUuid(ticketId)) {
      console.log('[update-support-ticket] Missing or invalid ticket ID');
      return new Response(
        JSON.stringify({ error: 'Ticket ID is required' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const invalid = validateTicketUpdate({ status, priority, notes });
    if (invalid) return corsErrorResponse(invalid, 400, adminCorsHeaders);

    // Tenant check before anything is changed, returned or emailed: the caller
    // must work on the ticket's widget (owner, agent, assigned user) or be an admin.
    const { data: existing, error: lookupError } = await serviceClient
      .from('support_tickets')
      .select('id, widget_id')
      .eq('id', ticketId)
      .maybeSingle();
    if (lookupError) {
      console.error('[update-support-ticket] Error loading ticket:', lookupError);
      return corsErrorResponse('Failed to load ticket', 500, adminCorsHeaders);
    }
    if (!existing) return corsErrorResponse('Ticket not found', 404, adminCorsHeaders);
    const mayUpdate = existing.widget_id
      ? await verifyUserWidgetAccess(serviceClient, user.id, existing.widget_id)
      : await isPlatformAdmin(serviceClient, user.id);
    if (!mayUpdate) {
      console.warn('[update-support-ticket] Access denied', { userId: user.id, ticketId });
      return corsErrorResponse('You do not have access to this ticket', 403, adminCorsHeaders);
    }

    const updateData: Record<string, unknown> = {};
    if (status) updateData.status = status;
    if (priority) updateData.priority = priority;
    if (notes !== undefined) updateData.notes = notes;

    console.log('[update-support-ticket] Update data:', JSON.stringify(updateData));

    // Check if there's anything to update
    if (Object.keys(updateData).length === 0) {
      console.log('[update-support-ticket] No fields to update');
      return new Response(
        JSON.stringify({ error: 'No fields to update' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Use existing serviceClient for database operations

    const { data: ticket, error: updateError } = await serviceClient
      .from('support_tickets')
      .update(updateData)
      .eq('id', ticketId)
      .select()
      .single();

    if (updateError) {
      console.error('[update-support-ticket] Error updating ticket:', updateError);
      return new Response(
        JSON.stringify({ error: updateError.message || 'Failed to update ticket' }),
        { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[update-support-ticket] Ticket updated successfully:', ticket.id);

    // Send email notification if visitor email exists
    if (ticket.visitor_email && (status || priority)) {
      try {
        console.log('[update-support-ticket] Sending notification email to:', ticket.visitor_email);
        await serviceClient.functions.invoke('send-ticket-notification', {
          body: {
            visitorEmail: ticket.visitor_email,
            ticketNumber: ticket.ticket_number,
            subject: ticket.subject,
            status: ticket.status,
            priority: ticket.priority,
            widgetId: ticket.widget_id
          }
        });
        console.log('[update-support-ticket] Notification email sent');
      } catch (emailError) {
        console.error('[update-support-ticket] Error sending notification email:', emailError);
        // Don't fail the request if email fails
      }
    }

    // Send SMS/WhatsApp notifications to agents if status changed
    if (ticket.widget_id && status) {
      try {
        console.log('[update-support-ticket] Sending Twilio notifications for status change');
        await serviceClient.functions.invoke('notify-agents-twilio', {
          headers: internalAuthHeaders(),
          body: {
            widgetId: ticket.widget_id,
            notificationType: 'ticket_update',
            message: `📋 Ticket ${ticket.ticket_number} status changed to ${status.toUpperCase()}. Subject: ${ticket.subject}`,
            ticketId: ticket.id
          }
        });
        console.log('[update-support-ticket] Twilio notifications sent');
      } catch (twilioError) {
        console.error('[update-support-ticket] Error sending Twilio notifications:', twilioError);
        // Don't fail the request if Twilio fails
      }
    }

    return new Response(
      JSON.stringify({ ticket }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[update-support-ticket] Error:', error);
    return new Response(
      JSON.stringify({ error: errorMessage(error) || String(error) || 'Failed to update ticket' }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
