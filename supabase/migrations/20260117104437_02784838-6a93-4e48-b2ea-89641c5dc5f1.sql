-- Add email notification preferences columns to agent_notification_preferences
ALTER TABLE public.agent_notification_preferences
ADD COLUMN IF NOT EXISTS email_enabled boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS email_daily_recap boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS email_human_support_requests boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS daily_recap_hour integer DEFAULT 18,
ADD COLUMN IF NOT EXISTS daily_recap_timezone text DEFAULT 'Europe/Amsterdam';

-- Add email notification settings to widget_configurations  
ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS email_notifications_enabled boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS email_daily_recap boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS email_human_support_requests boolean DEFAULT true,
ADD COLUMN IF NOT EXISTS daily_recap_hour integer DEFAULT 18,
ADD COLUMN IF NOT EXISTS daily_recap_timezone text DEFAULT 'Europe/Amsterdam';

-- Add comment for clarity
COMMENT ON COLUMN public.agent_notification_preferences.email_daily_recap IS 'Whether to receive daily recap emails at the configured hour';
COMMENT ON COLUMN public.agent_notification_preferences.email_human_support_requests IS 'Whether to receive immediate emails when human support is requested';
COMMENT ON COLUMN public.widget_configurations.email_daily_recap IS 'Whether widget admins receive daily recap emails';
COMMENT ON COLUMN public.widget_configurations.email_human_support_requests IS 'Whether widget admins receive immediate emails for human support requests';