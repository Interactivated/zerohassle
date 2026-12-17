-- Add tickets and multi-chat toggle columns to widget_configurations
ALTER TABLE public.widget_configurations 
  ADD COLUMN IF NOT EXISTS tickets_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS multi_chat_enabled boolean NOT NULL DEFAULT true;