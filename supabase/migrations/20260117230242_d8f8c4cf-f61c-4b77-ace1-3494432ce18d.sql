-- Add SMS and WhatsApp notification preferences to agent_notification_preferences table
ALTER TABLE public.agent_notification_preferences 
ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS sms_phone_number text,
ADD COLUMN IF NOT EXISTS sms_new_requests boolean NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS sms_new_messages boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS sms_ticket_updates boolean NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS whatsapp_enabled boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS whatsapp_phone_number text,
ADD COLUMN IF NOT EXISTS whatsapp_new_requests boolean NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS whatsapp_new_messages boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS whatsapp_ticket_updates boolean NOT NULL DEFAULT true;

-- Add index for quick lookups of users with SMS/WhatsApp enabled
CREATE INDEX IF NOT EXISTS idx_agent_notification_sms_enabled 
ON public.agent_notification_preferences(user_id) 
WHERE sms_enabled = true;

CREATE INDEX IF NOT EXISTS idx_agent_notification_whatsapp_enabled 
ON public.agent_notification_preferences(user_id) 
WHERE whatsapp_enabled = true;

-- Create notification log entries for SMS/WhatsApp if not already tracked
-- (notification_logs table already exists with provider field that can store 'twilio_sms' or 'twilio_whatsapp')