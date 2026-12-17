-- Add last_reminder_at field to support_sessions table to track when we last showed the "agent is helping" reminder
ALTER TABLE public.support_sessions 
ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMP WITH TIME ZONE;