import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

interface NotifyAgentsRequest {
  widgetId: string;
  notificationType: 'new_request' | 'new_message' | 'ticket_update';
  message: string;
  ticketId?: string;
  conversationId?: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // SECURITY: Validate internal service-to-service authentication
  const internalSecret = req.headers.get('x-internal-secret');
  const expectedSecret = Deno.env.get('INTERNAL_SERVICE_SECRET');
  
  if (!expectedSecret || internalSecret !== expectedSecret) {
    console.error('[notify-agents-twilio] Unauthorized: invalid or missing internal secret');
    return new Response(
      JSON.stringify({ error: 'Unauthorized' }),
      { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { widgetId, notificationType, message, ticketId, conversationId }: NotifyAgentsRequest = await req.json();

    if (!widgetId || !notificationType || !message) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[notify-agents-twilio] Processing ${notificationType} for widget ${widgetId}`);

    // Get widget to find owner
    const { data: widget, error: widgetError } = await supabase
      .from('widget_configurations')
      .select('owner_user_id')
      .eq('id', widgetId)
      .single();

    if (widgetError || !widget) {
      console.error('[notify-agents-twilio] Widget not found:', widgetError);
      return new Response(
        JSON.stringify({ error: 'Widget not found' }),
        { status: 404, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get all agents for this widget (owner + support agents + assigned users)
    const agentUserIds = new Set<string>();
    agentUserIds.add(widget.owner_user_id);

    // Get support agents
    const { data: agents } = await supabase
      .from('support_agents')
      .select('user_id')
      .eq('widget_id', widgetId)
      .not('user_id', 'is', null);

    if (agents) {
      agents.forEach(a => a.user_id && agentUserIds.add(a.user_id));
    }

    // Get assigned users
    const { data: assigned } = await supabase
      .from('user_widget_assignments')
      .select('user_id')
      .eq('widget_id', widgetId);

    if (assigned) {
      assigned.forEach(a => agentUserIds.add(a.user_id));
    }

    console.log(`[notify-agents-twilio] Found ${agentUserIds.size} potential recipients`);

    // Get notification preferences for all agents
    const { data: preferences, error: prefsError } = await supabase
      .from('agent_notification_preferences')
      .select('*')
      .in('user_id', Array.from(agentUserIds))
      .is('widget_id', null);

    if (prefsError) {
      console.error('[notify-agents-twilio] Error fetching preferences:', prefsError);
    }

    const results: { userId: string; sms?: boolean; whatsapp?: boolean; error?: string }[] = [];

    for (const userId of agentUserIds) {
      const prefs = preferences?.find(p => p.user_id === userId);
      
      if (!prefs) {
        console.log(`[notify-agents-twilio] No preferences for user ${userId}, skipping`);
        continue;
      }

      // Check quiet hours
      if (prefs.quiet_hours_enabled) {
        const now = new Date();
        const tz = prefs.quiet_hours_timezone || 'UTC';
        const timeStr = now.toLocaleTimeString('en-US', { 
          timeZone: tz, 
          hour: '2-digit', 
          minute: '2-digit', 
          hour12: false 
        });
        
        const start = prefs.quiet_hours_start;
        const end = prefs.quiet_hours_end;
        
        // Simple check (doesn't handle overnight properly but covers most cases)
        if (start < end) {
          if (timeStr >= start && timeStr < end) {
            console.log(`[notify-agents-twilio] Quiet hours active for user ${userId}`);
            continue;
          }
        } else {
          if (timeStr >= start || timeStr < end) {
            console.log(`[notify-agents-twilio] Quiet hours active for user ${userId}`);
            continue;
          }
        }
      }

      const result: { userId: string; sms?: boolean; whatsapp?: boolean; error?: string } = { userId };

      // Check SMS preferences
      if (prefs.sms_enabled && prefs.sms_phone_number) {
        const shouldSendSms = 
          (notificationType === 'new_request' && prefs.sms_new_requests) ||
          (notificationType === 'new_message' && prefs.sms_new_messages) ||
          (notificationType === 'ticket_update' && prefs.sms_ticket_updates);

        if (shouldSendSms) {
          try {
            const { error: smsError } = await supabase.functions.invoke('send-twilio-notification', {
              headers: {
                'x-internal-secret': Deno.env.get('INTERNAL_SERVICE_SECRET') || '',
              },
              body: {
                type: 'sms',
                to: prefs.sms_phone_number,
                message,
                notificationType,
                widgetId,
                ticketId,
                conversationId,
              }
            });

            result.sms = !smsError;
            if (smsError) {
              console.error(`[notify-agents-twilio] SMS failed for ${userId}:`, smsError);
            }
          } catch (e) {
            console.error(`[notify-agents-twilio] SMS exception for ${userId}:`, e);
            result.sms = false;
          }
        }
      }

      // Check WhatsApp preferences
      if (prefs.whatsapp_enabled && prefs.whatsapp_phone_number) {
        const shouldSendWhatsApp = 
          (notificationType === 'new_request' && prefs.whatsapp_new_requests) ||
          (notificationType === 'new_message' && prefs.whatsapp_new_messages) ||
          (notificationType === 'ticket_update' && prefs.whatsapp_ticket_updates);

        if (shouldSendWhatsApp) {
          try {
            const { error: waError } = await supabase.functions.invoke('send-twilio-notification', {
              headers: {
                'x-internal-secret': Deno.env.get('INTERNAL_SERVICE_SECRET') || '',
              },
              body: {
                type: 'whatsapp',
                to: prefs.whatsapp_phone_number,
                message,
                notificationType,
                widgetId,
                ticketId,
                conversationId,
              }
            });

            result.whatsapp = !waError;
            if (waError) {
              console.error(`[notify-agents-twilio] WhatsApp failed for ${userId}:`, waError);
            }
          } catch (e) {
            console.error(`[notify-agents-twilio] WhatsApp exception for ${userId}:`, e);
            result.whatsapp = false;
          }
        }
      }

      results.push(result);
    }

    console.log(`[notify-agents-twilio] Completed with results:`, results);

    return new Response(
      JSON.stringify({ success: true, results }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[notify-agents-twilio] Error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
