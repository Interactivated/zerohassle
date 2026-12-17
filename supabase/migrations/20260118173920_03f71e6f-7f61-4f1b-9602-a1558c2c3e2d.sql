-- Add column to store custom AI API key directly (encrypted at rest by Supabase)
ALTER TABLE public.widget_configurations 
ADD COLUMN IF NOT EXISTS custom_ai_api_key TEXT DEFAULT NULL;

-- Add comment for documentation
COMMENT ON COLUMN public.widget_configurations.custom_ai_api_key IS 'User-provided API key for custom LLM provider';