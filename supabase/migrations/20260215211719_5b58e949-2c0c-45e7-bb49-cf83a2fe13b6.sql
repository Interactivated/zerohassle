-- Add appointment scheduling fields to widget_configurations
ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS appointment_scheduling_enabled boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS appointment_calendar_link text DEFAULT NULL;