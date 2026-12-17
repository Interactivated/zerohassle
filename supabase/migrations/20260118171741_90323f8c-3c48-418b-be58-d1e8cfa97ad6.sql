-- Add unique constraint to prevent future duplicates on (user_id, widget_id)
-- widget_id can be null (for global preferences), so we need a unique index that handles nulls properly
CREATE UNIQUE INDEX IF NOT EXISTS agent_notification_preferences_user_widget_unique 
ON public.agent_notification_preferences (user_id, COALESCE(widget_id, '00000000-0000-0000-0000-000000000000'::uuid));