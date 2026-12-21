import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { requireCronOrAdmin } from "../_shared/internal-auth.ts";

// Retention periods in days based on plan type
const RETENTION_DAYS: Record<string, number> = {
  'free': 7,
  'pro': 30,
  'plus': 365,
  'enterprise': 3650, // 10 years for enterprise
};

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Scheduled job that deletes data: only the cron secret (or an administrator) may run it.
    const access = await requireCronOrAdmin(req, supabase, adminCorsHeaders);
    if ('response' in access) return access.response;

    console.log('Starting data retention enforcement...');

    const results = {
      messagesDeleted: 0,
      conversationsDeleted: 0,
      sessionsDeleted: 0,
      otpsDeleted: 0,
      scheduledDeletionsProcessed: 0,
      errors: [] as string[],
    };

    // 1. Get all subscriptions with their retention periods
    const { data: subscriptions, error: subError } = await supabase
      .from('subscriptions')
      .select('user_id, plan_type');

    if (subError) {
      console.error('Failed to fetch subscriptions:', subError);
      results.errors.push(`Subscriptions fetch error: ${subError.message}`);
    }

    // 2. Process each subscription's data retention
    if (subscriptions) {
      for (const sub of subscriptions) {
        const retentionDays = RETENTION_DAYS[sub.plan_type] || RETENTION_DAYS['free'];
        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

        // Get user's widgets
        const { data: widgets } = await supabase
          .from('widget_configurations')
          .select('id')
          .eq('user_id', sub.user_id);

        if (widgets && widgets.length > 0) {
          const widgetIds = widgets.map(w => w.id);

          // Delete old chat messages
          const { count: msgCount, error: msgError } = await supabase
            .from('chat_messages')
            .delete()
            .in('widget_id', widgetIds)
            .lt('created_at', cutoffDate.toISOString());

          if (msgError) {
            results.errors.push(`Message deletion error for user ${sub.user_id}: ${msgError.message}`);
          } else {
            results.messagesDeleted += msgCount || 0;
          }

          // Delete old chat conversations (only if all messages are deleted)
          const { count: convCount, error: convError } = await supabase
            .from('chat_conversations')
            .delete()
            .eq('user_id', sub.user_id)
            .lt('created_at', cutoffDate.toISOString());

          if (convError) {
            results.errors.push(`Conversation deletion error for user ${sub.user_id}: ${convError.message}`);
          } else {
            results.conversationsDeleted += convCount || 0;
          }
        }
      }
    }

    // 3. Clean up expired OTPs (always, regardless of plan)
    const { count: otpCount, error: otpError } = await supabase
      .from('ticket_otp_tokens')
      .delete()
      .lt('expires_at', new Date().toISOString());

    if (otpError) {
      results.errors.push(`OTP cleanup error: ${otpError.message}`);
    } else {
      results.otpsDeleted = otpCount || 0;
    }

    // 4. Clean up old visitor sessions (older than 90 days)
    const sessionCutoff = new Date();
    sessionCutoff.setDate(sessionCutoff.getDate() - 90);

    const { count: sessionCount, error: sessionError } = await supabase
      .from('visitor_sessions')
      .delete()
      .lt('created_at', sessionCutoff.toISOString());

    if (sessionError) {
      results.errors.push(`Session cleanup error: ${sessionError.message}`);
    } else {
      results.sessionsDeleted = sessionCount || 0;
    }

    // 5. Process scheduled account deletions that are due
    const { data: dueDeletions, error: delError } = await supabase
      .from('deletion_requests')
      .select('*')
      .eq('status', 'pending')
      .lte('scheduled_deletion_at', new Date().toISOString());

    if (delError) {
      results.errors.push(`Scheduled deletions fetch error: ${delError.message}`);
    } else if (dueDeletions && dueDeletions.length > 0) {
      for (const deletion of dueDeletions) {
        try {
          // Call the delete-user-data function for each scheduled deletion
          const response = await fetch(`${supabaseUrl}/functions/v1/delete-user-data`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${supabaseServiceKey}`,
            },
            body: JSON.stringify({
              action: 'delete',
              confirm: true,
              userId: deletion.user_id, // Admin override
            }),
          });

          if (response.ok) {
            results.scheduledDeletionsProcessed++;
            console.log(`Processed scheduled deletion for user: ${deletion.user_id}`);
          } else {
            const error = await response.text();
            results.errors.push(`Failed to process deletion for ${deletion.user_id}: ${error}`);
          }
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : 'Unknown error';
          results.errors.push(`Exception processing deletion for ${deletion.user_id}: ${errMsg}`);
        }
      }
    }

    // 6. Log the enforcement run
    await supabase.from('admin_audit_log').insert({
      action_type: 'data_retention_enforcement',
      action_description: 'Automated data retention policy enforcement',
      target_table: 'multiple',
      metadata: results,
    });

    console.log('Data retention enforcement completed:', results);

    return new Response(
      JSON.stringify({ 
        message: 'Data retention enforcement completed',
        results,
      }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    console.error('Error in enforce-data-retention:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: 'Failed to enforce data retention', details: errorMessage }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
