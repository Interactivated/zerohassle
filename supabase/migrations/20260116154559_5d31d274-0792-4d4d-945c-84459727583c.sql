-- Add notification preferences table for agents
CREATE TABLE public.agent_notification_preferences (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  widget_id UUID REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  
  -- Notification frequency settings
  notify_first_message_only BOOLEAN DEFAULT false,
  bundle_notifications BOOLEAN DEFAULT false,
  bundle_interval_minutes INTEGER DEFAULT 5,
  
  -- Quiet hours settings
  quiet_hours_enabled BOOLEAN DEFAULT false,
  quiet_hours_start TIME DEFAULT '22:00',
  quiet_hours_end TIME DEFAULT '08:00',
  quiet_hours_timezone TEXT DEFAULT 'UTC',
  
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  
  UNIQUE(user_id, widget_id)
);

-- Enable RLS
ALTER TABLE public.agent_notification_preferences ENABLE ROW LEVEL SECURITY;

-- Agents can view their own preferences
CREATE POLICY "Agents can view own preferences" 
ON public.agent_notification_preferences 
FOR SELECT 
USING (auth.uid() = user_id);

-- Agents can insert their own preferences
CREATE POLICY "Agents can insert own preferences" 
ON public.agent_notification_preferences 
FOR INSERT 
WITH CHECK (auth.uid() = user_id);

-- Agents can update their own preferences
CREATE POLICY "Agents can update own preferences" 
ON public.agent_notification_preferences 
FOR UPDATE 
USING (auth.uid() = user_id);

-- Add unread_count to support_sessions for quick display
ALTER TABLE public.support_sessions ADD COLUMN IF NOT EXISTS unread_count INTEGER DEFAULT 0;

-- Add last_notified_at to track notification bundling per session
ALTER TABLE public.support_sessions ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMP WITH TIME ZONE;

-- Create index for efficient preference lookup
CREATE INDEX IF NOT EXISTS idx_agent_notification_preferences_user_widget 
ON public.agent_notification_preferences(user_id, widget_id);

-- Update trigger for preferences
CREATE TRIGGER update_agent_notification_preferences_updated_at
BEFORE UPDATE ON public.agent_notification_preferences
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();