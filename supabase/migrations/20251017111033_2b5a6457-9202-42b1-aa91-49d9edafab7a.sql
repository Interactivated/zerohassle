-- Add widget title and welcome message fields to widget_configurations
ALTER TABLE public.widget_configurations
ADD COLUMN widget_title text,
ADD COLUMN welcome_message text;

COMMENT ON COLUMN public.widget_configurations.widget_title IS 'Custom title shown at the top of the chat widget';
COMMENT ON COLUMN public.widget_configurations.welcome_message IS 'Custom welcome message shown when widget is opened';