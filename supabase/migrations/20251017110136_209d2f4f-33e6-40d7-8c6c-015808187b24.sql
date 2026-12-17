-- Add knowledge source website field to widget_configurations
ALTER TABLE public.widget_configurations
ADD COLUMN knowledge_source_website text;

COMMENT ON COLUMN public.widget_configurations.knowledge_source_website IS 'Website URL to use as main source of data for AI answers';