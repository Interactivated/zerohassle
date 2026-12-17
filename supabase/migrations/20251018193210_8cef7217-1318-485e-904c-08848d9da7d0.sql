-- Add admin_email field to widget_configurations
ALTER TABLE public.widget_configurations
ADD COLUMN admin_email text;