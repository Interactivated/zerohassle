-- Add new columns to widget_configurations for AI customization
ALTER TABLE public.widget_configurations
ADD COLUMN google_drive_connected boolean DEFAULT false,
ADD COLUMN google_drive_folder_id text,
ADD COLUMN ai_name text,
ADD COLUMN ai_specialization text,
ADD COLUMN training_data_file_name text,
ADD COLUMN training_data_content text;

-- Add comment explaining the purpose
COMMENT ON COLUMN public.widget_configurations.google_drive_connected IS 'Whether Google Drive integration is enabled for this widget';
COMMENT ON COLUMN public.widget_configurations.google_drive_folder_id IS 'Google Drive folder ID for storing training documents';
COMMENT ON COLUMN public.widget_configurations.ai_name IS 'Custom AI name for this widget (e.g., "I am Alex")';
COMMENT ON COLUMN public.widget_configurations.ai_specialization IS 'Custom AI specialization for this widget (e.g., "I am specialized in e-commerce")';
COMMENT ON COLUMN public.widget_configurations.training_data_file_name IS 'Name of the uploaded training data file';
COMMENT ON COLUMN public.widget_configurations.training_data_content IS 'Content of the training data for this specific widget';