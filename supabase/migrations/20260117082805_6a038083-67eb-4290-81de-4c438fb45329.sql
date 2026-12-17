-- Add widget_version column for staged deployments
ALTER TABLE public.widget_configurations 
ADD COLUMN IF NOT EXISTS widget_version text DEFAULT 'stable';

-- Add comment explaining the column
COMMENT ON COLUMN public.widget_configurations.widget_version IS 'Widget bundle version: stable (production) or canary (staging/testing)';

-- Set your-domain.example to canary for testing new versions first
UPDATE public.widget_configurations 
SET widget_version = 'canary' 
WHERE domain IN ('your-domain.example', 'www.your-domain.example', 'your-app.lovable.app');