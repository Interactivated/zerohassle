import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { Resend } from 'https://esm.sh/resend@4.0.0';
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { requireCronOrAdmin } from "../_shared/internal-auth.ts";
import { buildDeletionScheduledEmailHtml, buildDeletionReminderEmailHtml } from "../_shared/email-templates.ts";
import { table, type DbClient } from "../_shared/types.ts";

// Helper to log notification attempts
async function logNotification(
  supabase: DbClient,
  type: string,
  provider: string,
  success: boolean,
  data: {
    recipientEmail?: string;
    subject?: string;
    body?: string;
    providerResponse?: unknown;
    errorMessage?: string;
    metadata?: unknown;
  }
) {
  try {
    await table(supabase, "notification_logs").insert({
      notification_type: type,
      provider: provider,
      success: success,
      recipient_email: data.recipientEmail,
      subject: data.subject,
      body: data.body?.substring(0, 500),
      provider_response: data.providerResponse,
      error_message: data.errorMessage,
      metadata: data.metadata,
    });
  } catch (logError) {
    console.error("[notification-log] Failed to log notification:", logError);
  }
}

// Send deletion scheduled email
async function sendDeletionScheduledEmail(
  resend: Resend,
  supabase: DbClient,
  email: string,
  scheduledDate: Date
) {
  const formattedDate = scheduledDate.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const emailSubject = "Account Deletion Scheduled - ZeroHassle AI";

  try {
    const emailResponse = await resend.emails.send({
      from: "ZeroHassle AI <noreply@zerohassle.ai>",
      to: [email],
      subject: emailSubject,
      html: buildDeletionScheduledEmailHtml({ formattedDate }),
    });

    await logNotification(supabase, "deletion_scheduled", "resend", !emailResponse.error, {
      recipientEmail: email,
      subject: emailSubject,
      body: "Account deletion scheduled notification",
      providerResponse: emailResponse.error ? { error: emailResponse.error } : { id: emailResponse.data?.id },
      errorMessage: emailResponse.error?.message,
      metadata: { scheduledDate: scheduledDate.toISOString() },
    });

    console.log("[delete-user-data] Deletion scheduled email sent:", emailResponse);
    return emailResponse;
  } catch (error) {
    console.error("[delete-user-data] Failed to send deletion scheduled email:", error);
    return null;
  }
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const resend = resendApiKey ? new Resend(resendApiKey) : null;

    const authHeader = req.headers.get('authorization');
    
    // Handle cron job for 7-day reminder emails
    const body = await req.json().catch(() => ({}));
    if (body.action === 'send-reminders') {
      // Scheduled job: only the cron secret (or an administrator) may run it.
      const access = await requireCronOrAdmin(req, supabase, adminCorsHeaders);
      if ('response' in access) return access.response;

      console.log("[delete-user-data] Running 7-day reminder check");
      
      const sevenDaysFromNow = new Date();
      sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + 7);
      const sevenDaysStart = new Date(sevenDaysFromNow);
      sevenDaysStart.setHours(0, 0, 0, 0);
      const sevenDaysEnd = new Date(sevenDaysFromNow);
      sevenDaysEnd.setHours(23, 59, 59, 999);

      const { data: pendingDeletions, error: fetchError } = await supabase
        .from('deletion_requests')
        .select('*')
        .eq('status', 'pending')
        .gte('scheduled_deletion_at', sevenDaysStart.toISOString())
        .lte('scheduled_deletion_at', sevenDaysEnd.toISOString());

      if (fetchError) {
        console.error("[delete-user-data] Error fetching pending deletions:", fetchError);
        throw fetchError;
      }

      console.log(`[delete-user-data] Found ${pendingDeletions?.length || 0} accounts scheduled for deletion in 7 days`);

      let sentCount = 0;
      for (const request of pendingDeletions || []) {
        if (resend) {
          await sendReminderEmail(resend, supabase, request.user_email, new Date(request.scheduled_deletion_at));
          sentCount++;
        }
      }

      return new Response(
        JSON.stringify({ message: `Sent ${sentCount} reminder emails` }),
        { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Regular user requests require auth
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Authorization header required' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get user from token
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: userError } = await supabase.auth.getUser(token);
    
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Invalid or expired token' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { action, confirm } = body;

    // Handle immediate deletion or scheduled deletion
    if (action === 'schedule') {
      // Schedule deletion for 30 days from now (GDPR grace period)
      const scheduledDate = new Date();
      scheduledDate.setDate(scheduledDate.getDate() + 30);

      const { data: existingRequest } = await supabase
        .from('deletion_requests')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .single();

      if (existingRequest) {
        return new Response(
          JSON.stringify({ 
            message: 'Deletion already scheduled',
            scheduledFor: existingRequest.scheduled_deletion_at,
          }),
          { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: request, error: insertError } = await supabase
        .from('deletion_requests')
        .insert({
          user_id: user.id,
          user_email: user.email!,
          scheduled_deletion_at: scheduledDate.toISOString(),
          status: 'pending',
        })
        .select()
        .single();

      if (insertError) {
        throw insertError;
      }

      // Send confirmation email
      if (resend && user.email) {
        await sendDeletionScheduledEmail(resend, supabase, user.email, scheduledDate);
      }

      console.log(`Deletion scheduled for user ${user.id} on ${scheduledDate.toISOString()}`);

      return new Response(
        JSON.stringify({ 
          message: 'Account deletion scheduled',
          scheduledFor: scheduledDate.toISOString(),
          requestId: request.id,
        }),
        { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'cancel') {
      // Cancel scheduled deletion
      const { error: cancelError } = await supabase
        .from('deletion_requests')
        .update({ status: 'cancelled' })
        .eq('user_id', user.id)
        .eq('status', 'pending');

      if (cancelError) {
        throw cancelError;
      }

      console.log(`Deletion cancelled for user ${user.id}`);

      return new Response(
        JSON.stringify({ message: 'Deletion request cancelled' }),
        { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'delete' && confirm === true) {
      // Perform immediate deletion
      console.log(`Starting immediate deletion for user: ${user.id}`);
      
      const deletionResults: Record<string, { deleted: number; error?: string }> = {};

      // Get user's widgets first
      const { data: widgets } = await supabase
        .from('widget_configurations')
        .select('id')
        .eq('user_id', user.id);
      
      const widgetIds = widgets?.map(w => w.id) || [];

      // 1. Delete chat messages for user's widgets
      if (widgetIds.length > 0) {
        const { count, error } = await supabase
          .from('chat_messages')
          .delete()
          .in('widget_id', widgetIds);
        deletionResults.chatMessages = { deleted: count || 0, error: error?.message };
      }

      // 2. Delete chat conversations
      const { count: convCount, error: convError } = await supabase
        .from('chat_conversations')
        .delete()
        .eq('user_id', user.id);
      deletionResults.conversations = { deleted: convCount || 0, error: convError?.message };

      // 3. Delete ticket messages (for tickets created by user)
      const { data: tickets } = await supabase
        .from('support_tickets')
        .select('id')
        .eq('created_by', user.id);
      
      if (tickets && tickets.length > 0) {
        const ticketIds = tickets.map(t => t.id);
        const { count: tmCount, error: tmError } = await supabase
          .from('ticket_messages')
          .delete()
          .in('ticket_id', ticketIds);
        deletionResults.ticketMessages = { deleted: tmCount || 0, error: tmError?.message };
      }

      // 4. Delete support tickets
      const { count: ticketCount, error: ticketError } = await supabase
        .from('support_tickets')
        .delete()
        .eq('created_by', user.id);
      deletionResults.supportTickets = { deleted: ticketCount || 0, error: ticketError?.message };

      // 5. Delete knowledge documents for user's widgets
      if (widgetIds.length > 0) {
        const { count: kdCount, error: kdError } = await supabase
          .from('knowledge_documents')
          .delete()
          .in('widget_id', widgetIds);
        deletionResults.knowledgeDocuments = { deleted: kdCount || 0, error: kdError?.message };
      }

      // 6. Delete widget configurations
      const { count: widgetCount, error: widgetError } = await supabase
        .from('widget_configurations')
        .delete()
        .eq('user_id', user.id);
      deletionResults.widgets = { deleted: widgetCount || 0, error: widgetError?.message };

      // 7. Delete push subscriptions
      const { count: pushCount, error: pushError } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', user.id);
      deletionResults.pushSubscriptions = { deleted: pushCount || 0, error: pushError?.message };

      // 8. Delete notification preferences
      const { count: notifCount, error: notifError } = await supabase
        .from('notification_preferences')
        .delete()
        .eq('user_id', user.id);
      deletionResults.notificationPreferences = { deleted: notifCount || 0, error: notifError?.message };

      // 9. Delete consent records
      const { count: consentCount, error: consentError } = await supabase
        .from('consent_records')
        .delete()
        .eq('user_id', user.id);
      deletionResults.consentRecords = { deleted: consentCount || 0, error: consentError?.message };

      // 10. Delete user roles
      const { count: roleCount, error: roleError } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', user.id);
      deletionResults.userRoles = { deleted: roleCount || 0, error: roleError?.message };

      // 11. Delete subscription
      const { count: subCount, error: subError } = await supabase
        .from('subscriptions')
        .delete()
        .eq('user_id', user.id);
      deletionResults.subscription = { deleted: subCount || 0, error: subError?.message };

      // 12. Update deletion request to completed
      await supabase
        .from('deletion_requests')
        .update({ 
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('user_id', user.id)
        .eq('status', 'pending');

      // 13. Log the deletion in audit log (with anonymized user reference)
      await supabase.from('admin_audit_log').insert({
        user_id: user.id,
        action_type: 'account_deletion',
        action_description: 'User account and all associated data deleted (GDPR)',
        target_table: 'multiple',
        metadata: { 
          deletionResults,
          deletedAt: new Date().toISOString(),
        },
      });

      // 14. Finally, delete the user from auth.users
      const { error: deleteUserError } = await supabase.auth.admin.deleteUser(user.id);
      
      if (deleteUserError) {
        console.error('Failed to delete auth user:', deleteUserError);
        deletionResults.authUser = { deleted: 0, error: deleteUserError.message };
      } else {
        deletionResults.authUser = { deleted: 1 };
      }

      console.log(`Deletion completed for user: ${user.id}`, deletionResults);

      return new Response(
        JSON.stringify({ 
          message: 'Account and all data deleted successfully',
          deletionResults,
        }),
        { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ error: 'Invalid action. Use "schedule", "cancel", or "delete"' }),
      { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    console.error('Error in delete-user-data:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: 'Failed to process deletion request', details: errorMessage }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});

// Send 7-day reminder email
async function sendReminderEmail(
  resend: Resend,
  supabase: DbClient,
  email: string,
  scheduledDate: Date
) {
  const formattedDate = scheduledDate.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const emailSubject = "⚠️ Account Deletion in 7 Days - ZeroHassle AI";

  try {
    const emailResponse = await resend.emails.send({
      from: "ZeroHassle AI <noreply@zerohassle.ai>",
      to: [email],
      subject: emailSubject,
      html: buildDeletionReminderEmailHtml({ formattedDate }),
    });

    await logNotification(supabase, "deletion_reminder", "resend", !emailResponse.error, {
      recipientEmail: email,
      subject: emailSubject,
      body: "7-day deletion reminder notification",
      providerResponse: emailResponse.error ? { error: emailResponse.error } : { id: emailResponse.data?.id },
      errorMessage: emailResponse.error?.message,
      metadata: { scheduledDate: scheduledDate.toISOString() },
    });

    console.log("[delete-user-data] Reminder email sent:", emailResponse);
    return emailResponse;
  } catch (error) {
    console.error("[delete-user-data] Failed to send reminder email:", error);
    return null;
  }
}