import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Authorization header required' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get user from token
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: userError } = await supabase.auth.getUser(token);
    
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Invalid or expired token' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Exporting data for user: ${user.id}`);

    // Collect all user data from various tables
    const exportData: Record<string, unknown> = {
      exportDate: new Date().toISOString(),
      userId: user.id,
      email: user.email,
      createdAt: user.created_at,
    };

    // 1. User profile and subscription
    const { data: subscription } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .single();
    exportData.subscription = subscription;

    // 2. Widget configurations
    const { data: widgets } = await supabase
      .from('widget_configurations')
      .select('*')
      .eq('user_id', user.id);
    exportData.widgets = widgets || [];

    // 3. Chat conversations
    const { data: conversations } = await supabase
      .from('chat_conversations')
      .select('*')
      .eq('user_id', user.id);
    exportData.conversations = conversations || [];

    // 4. Chat messages (for user's widgets)
    if (widgets && widgets.length > 0) {
      const widgetIds = widgets.map(w => w.id);
      const { data: messages } = await supabase
        .from('chat_messages')
        .select('*')
        .in('widget_id', widgetIds);
      exportData.chatMessages = messages || [];
    } else {
      exportData.chatMessages = [];
    }

    // 5. Support tickets
    const { data: tickets } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('created_by', user.id);
    exportData.supportTickets = tickets || [];

    // 6. Ticket messages
    if (tickets && tickets.length > 0) {
      const ticketIds = tickets.map(t => t.id);
      const { data: ticketMessages } = await supabase
        .from('ticket_messages')
        .select('*')
        .in('ticket_id', ticketIds);
      exportData.ticketMessages = ticketMessages || [];
    } else {
      exportData.ticketMessages = [];
    }

    // 7. Consent records
    const { data: consents } = await supabase
      .from('consent_records')
      .select('*')
      .eq('user_id', user.id);
    exportData.consentRecords = consents || [];

    // 8. Notification preferences
    const { data: notificationPrefs } = await supabase
      .from('notification_preferences')
      .select('*')
      .eq('user_id', user.id);
    exportData.notificationPreferences = notificationPrefs || [];

    // 9. Push subscriptions
    const { data: pushSubs } = await supabase
      .from('push_subscriptions')
      .select('*')
      .eq('user_id', user.id);
    exportData.pushSubscriptions = pushSubs || [];

    // 10. User roles
    const { data: roles } = await supabase
      .from('user_roles')
      .select('*')
      .eq('user_id', user.id);
    exportData.userRoles = roles || [];

    // 11. Knowledge documents (for user's widgets)
    if (widgets && widgets.length > 0) {
      const widgetIds = widgets.map(w => w.id);
      const { data: knowledgeDocs } = await supabase
        .from('knowledge_documents')
        .select('id, widget_id, source_type, source_name, created_at, updated_at')
        .in('widget_id', widgetIds);
      exportData.knowledgeDocuments = knowledgeDocs || [];
    } else {
      exportData.knowledgeDocuments = [];
    }

    // Log the export action
    await supabase.from('admin_audit_log').insert({
      user_id: user.id,
      action_type: 'data_export',
      action_description: 'User exported their personal data (GDPR)',
      target_table: 'multiple',
      metadata: { tables_exported: Object.keys(exportData) },
    });

    console.log(`Data export completed for user: ${user.id}`);

    return new Response(
      JSON.stringify(exportData, null, 2),
      { 
        status: 200, 
        headers: { 
          ...adminCorsHeaders, 
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="zerohassle-data-export-${new Date().toISOString().split('T')[0]}.json"`,
        } 
      }
    );
  } catch (error: unknown) {
    console.error('Error exporting user data:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: 'Failed to export user data', details: errorMessage }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});