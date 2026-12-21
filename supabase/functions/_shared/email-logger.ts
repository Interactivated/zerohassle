import { table, type DbClient } from "./types.ts";
/**
 * Shared email logging utility for tracking all automated email deliveries
 */

interface EmailLogEntry {
  email_type: string;
  recipient_email: string;
  subject: string;
  status: 'pending' | 'sent' | 'failed' | 'bounced';
  provider?: string;
  provider_message_id?: string;
  error_message?: string;
  source_function: string;
  metadata?: Record<string, unknown>;
  user_id?: string;
  widget_id?: string;
  sent_at?: string;
}

/**
 * Log an email delivery to the email_delivery_logs table
 * 
 * @param supabaseClient - Supabase client with service role access
 * @param entry - Email log entry data
 * @returns Promise<void>
 */
export async function logEmailDelivery(
  supabaseClient: DbClient,
  entry: EmailLogEntry
): Promise<void> {
  try {
    const { error } = await table(supabaseClient, 'email_delivery_logs')
      .insert({
        email_type: entry.email_type,
        recipient_email: entry.recipient_email,
        subject: entry.subject,
        status: entry.status,
        provider: entry.provider || 'resend',
        provider_message_id: entry.provider_message_id,
        error_message: entry.error_message,
        source_function: entry.source_function,
        metadata: entry.metadata || {},
        user_id: entry.user_id,
        widget_id: entry.widget_id,
        sent_at: entry.status === 'sent' ? (entry.sent_at || new Date().toISOString()) : null,
      });

    if (error) {
      console.error('[email-logger] Failed to log email delivery:', error);
    }
  } catch (err) {
    // Don't throw - logging should never break the main flow
    console.error('[email-logger] Exception logging email delivery:', err);
  }
}

/**
 * Helper to log a successful email send
 */
export async function logEmailSuccess(
  supabaseClient: DbClient,
  sourceFunction: string,
  emailType: string,
  recipientEmail: string,
  subject: string,
  messageId?: string,
  options?: {
    userId?: string;
    widgetId?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await logEmailDelivery(supabaseClient, {
    email_type: emailType,
    recipient_email: recipientEmail,
    subject: subject,
    status: 'sent',
    provider_message_id: messageId,
    source_function: sourceFunction,
    user_id: options?.userId,
    widget_id: options?.widgetId,
    metadata: options?.metadata,
  });
}

/**
 * Helper to log a failed email send
 */
export async function logEmailFailure(
  supabaseClient: DbClient,
  sourceFunction: string,
  emailType: string,
  recipientEmail: string,
  subject: string,
  errorMessage: string,
  options?: {
    userId?: string;
    widgetId?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await logEmailDelivery(supabaseClient, {
    email_type: emailType,
    recipient_email: recipientEmail,
    subject: subject,
    status: 'failed',
    error_message: errorMessage,
    source_function: sourceFunction,
    user_id: options?.userId,
    widget_id: options?.widgetId,
    metadata: options?.metadata,
  });
}
