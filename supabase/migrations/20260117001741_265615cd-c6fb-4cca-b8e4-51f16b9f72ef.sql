-- Add reminder_cooldown_minutes column to widget_configurations
-- Default to 5 minutes (current hardcoded value)
ALTER TABLE public.widget_configurations 
ADD COLUMN IF NOT EXISTS reminder_cooldown_minutes integer NOT NULL DEFAULT 5;