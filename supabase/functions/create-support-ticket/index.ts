import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateVisitorSession } from "../_shared/visitor-session.ts";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimits, getClientIP } from "../_shared/cors.ts";
import { isInternalServiceRequest } from "../_shared/internal-auth.ts";
import { escapeLikePattern, normalizeTicketEmail, reachedStoredTicketLimit, ticketRateLimitRules } from "./limits.ts";

interface CreateTicketRequest {
  widgetId?: string;
  conversationId?: string;
  subject: string;
  description: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  visitorEmail?: string;
  createdByAgentId?: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const {
      widgetId,
      conversationId,
      subject,
      description,
      priority = 'medium',
      visitorEmail: rawVisitorEmail,
      createdByAgentId
    }: CreateTicketRequest = await req.json();

    // The address receives the ticket-created email, so it must be a real address.
    const emailKey = rawVisitorEmail ? normalizeTicketEmail(rawVisitorEmail) : null;
    if (rawVisitorEmail && !emailKey) {
      return corsErrorResponse('Invalid email address', 400, widgetCorsHeaders);
    }
    const visitorEmail = emailKey ? String(rawVisitorEmail).trim() : undefined;

    console.log('[create-support-ticket] Received:', { widgetId, conversationId, subject, priority });

    // Validate required fields (subject and description are mandatory)
    if (!subject || !description) {
      console.error('[create-support-ticket] Missing subject or description');
      return corsErrorResponse('Missing required fields: subject and description are required', 400, widgetCorsHeaders);
    }

    // SECURITY FIX: Check for authenticated user first
    const authHeader = req.headers.get('authorization');
    let userId: string | null = null;
    let isAuthenticated = false;
    
    if (authHeader) {
      const token = authHeader.replace('Bearer ', '');
      const supabaseClient = createClient(
        supabaseUrl,
        Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { authorization: authHeader } } }
      );
      const { data: { user } } = await supabaseClient.auth.getUser(token);
      if (user) {
        userId = user.id;
        isAuthenticated = true;
        console.log('[create-support-ticket] Authenticated user:', userId);
      }
    }

    // SECURITY FIX: For unauthenticated requests, validate visitor session cryptographically
    let validatedSessionId: string | null = null;
    if (!isAuthenticated) {
      validatedSessionId = await validateVisitorSession(req);
      
      if (!validatedSessionId) {
        console.log('[create-support-ticket] Invalid or missing session token for anonymous request');
        return corsErrorResponse('Unauthorized - valid session token required', 403, widgetCorsHeaders);
      }
      console.log('[create-support-ticket] Session validated:', validatedSessionId.substring(0, 8) + '...');
    }

    // Try to resolve widgetId from conversationId if not provided
    let finalWidgetId = widgetId;
    if (!finalWidgetId && conversationId) {
      console.log('[create-support-ticket] No widgetId, attempting to resolve from conversationId');
      const { data: conversation, error: convError } = await supabase
        .from('chat_conversations')
        .select('widget_id')
        .eq('id', conversationId)
        .maybeSingle();
      
      if (convError) {
        console.error('[create-support-ticket] Error fetching conversation:', convError);
      } else if (conversation?.widget_id) {
        finalWidgetId = conversation.widget_id;
        console.log('[create-support-ticket] Resolved widgetId from conversation:', finalWidgetId);
      }
    }

    // If still no widgetId, try to get a default widget
    if (!finalWidgetId) {
      console.log('[create-support-ticket] Still no widgetId, fetching default widget');
      const { data: defaultWidget, error: defaultError } = await supabase
        .from('widget_configurations')
        .select('id')
        .eq('domain', 'default')
        .maybeSingle();
      
      if (!defaultError && defaultWidget) {
        finalWidgetId = defaultWidget.id;
        console.log('[create-support-ticket] Using default widget:', finalWidgetId);
      } else {
        // Try to get any widget as last resort
        const { data: anyWidget } = await supabase
          .from('widget_configurations')
          .select('id')
          .limit(1)
          .maybeSingle();
        
        if (anyWidget) {
          finalWidgetId = anyWidget.id;
          console.log('[create-support-ticket] Using first available widget:', finalWidgetId);
        }
      }
    }

    if (!finalWidgetId) {
      console.error('[create-support-ticket] Could not resolve any widgetId');
      return corsErrorResponse('Could not determine widget for ticket. Please try again.', 400, widgetCorsHeaders);
    }

    // Rate limits, keyed on verified identity (session / user), the recipient
    // mailbox and the widget, so rotating network headers does not reset them.
    const limited = enforceRateLimits(ticketRateLimitRules({
      ip: getClientIP(req),
      internal: await isInternalServiceRequest(req),
      sessionId: validatedSessionId,
      userId,
      email: emailKey,
      widgetId: finalWidgetId,
    }), widgetCorsHeaders);
    if (limited) return limited;

    // The same ceilings checked against saved tickets, which holds across
    // function instances. A failed count never blocks a legitimate ticket.
    const reached = await reachedStoredTicketLimit(
      { sessionId: validatedSessionId, userId, email: emailKey, widgetId: finalWidgetId },
      async (q) => {
        const base = supabase.from('support_tickets').select('id', { count: 'exact', head: true }).gte('created_at', q.sinceIso);
        const { count, error } = await (q.caseInsensitive
          ? base.ilike(q.column, escapeLikePattern(q.value))
          : base.eq(q.column, q.value));
        if (error) console.error('[create-support-ticket] Limit count failed:', error.message);
        return error ? 0 : (count ?? 0);
      },
    );
    if (reached) {
      console.warn(`[create-support-ticket] Stored limit reached: ${reached}`);
      return corsErrorResponse('Too many tickets created. Please try again later.', 429, widgetCorsHeaders);
    }

    // Generate ticket number
    const { data: ticketNumber, error: numberError } = await supabase
      .rpc('generate_ticket_number', { p_widget_id: finalWidgetId });

    if (numberError) {
      console.error('[create-support-ticket] Error generating ticket number:', numberError);
      return corsErrorResponse('Failed to generate ticket number', 500, widgetCorsHeaders);
    }

    // Create ticket with validated visitor_session_id
    const { data: ticket, error: insertError } = await supabase
      .from('support_tickets')
      .insert({
        ticket_number: ticketNumber,
        widget_id: finalWidgetId,
        conversation_id: conversationId,
        subject,
        description,
        priority,
        visitor_email: visitorEmail,
        visitor_session_id: validatedSessionId, // Use cryptographically validated session ID
        created_by_user_id: userId,
        created_by_agent_id: createdByAgentId,
      })
      .select()
      .single();

    if (insertError) {
      console.error('[create-support-ticket] Error creating ticket:', insertError);
      return corsErrorResponse('Failed to create ticket', 500, widgetCorsHeaders);
    }

    // If conversation exists, add a system message
    if (conversationId) {
      await supabase
        .from('chat_messages')
        .insert({
          conversation_id: conversationId,
          role: 'system',
          content: `Support ticket ${ticketNumber} has been created: ${subject}`,
        });
    }

    // Send email notification if visitor email is provided
    if (visitorEmail) {
      console.log('[create-support-ticket] Sending email notification to:', visitorEmail);
      try {
        await supabase.functions.invoke('send-ticket-notification', {
          body: {
            visitorEmail,
            ticketNumber,
            subject,
            status: 'open',
            priority,
            widgetId: finalWidgetId || undefined,
          }
        });
        console.log('[create-support-ticket] Email notification sent');
      } catch (emailError) {
        console.error('[create-support-ticket] Failed to send email notification:', emailError);
        // Don't fail the ticket creation if email fails
      }
    }

    // Notify the tenant's configured lead recipient (only when one is configured).
    try {
      const brand = await loadEmailBrand(supabase, finalWidgetId);
      const resendKey = Deno.env.get('RESEND_API_KEY');
      if (brand.leadRecipient && resendKey) {
        const esc = (v: string) => String(v || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
        const resend = new Resend(resendKey);
        await resend.emails.send({
          from: brand.from('ZeroHassle Support <noreply@zerohassle.ai>'),
          to: [brand.leadRecipient],
          ...(visitorEmail ? { replyTo: visitorEmail } : {}),
          subject: `New support message ${ticketNumber}: ${subject}`.slice(0, 200),
          html: `<div style="font-family: Arial, sans-serif; max-width: 600px;">
            <h2>New support message via the chat</h2>
            <p><strong>Ticket:</strong> ${esc(ticketNumber)}</p>
            <p><strong>Visitor email:</strong> ${esc(visitorEmail || 'not provided')}</p>
            <p><strong>Priority:</strong> ${esc(priority)}</p>
            <p><strong>Subject:</strong> ${esc(subject)}</p>
            <p style="white-space: pre-wrap;">${esc(description)}</p>
            ${visitorEmail ? '<p>Reply to this email to answer the visitor directly.</p>' : ''}
          </div>`,
        });
      }
    } catch (notifyErr) {
      console.error('[create-support-ticket] Tenant notification failed:', notifyErr);
    }

    console.log('[create-support-ticket] Ticket created successfully:', ticketNumber);

    return corsResponse({ ticket }, { status: 200 }, widgetCorsHeaders);
  } catch (error) {
    console.error('Error in create-support-ticket:', error);
    return corsErrorResponse(String(error), 500, widgetCorsHeaders);
  }
});
