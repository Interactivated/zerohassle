-- Insert default AI model configuration if it doesn't exist
INSERT INTO public.global_settings (key, value, description)
VALUES (
  'ai_model_config',
  '{"default_model": "google/gemini-2.5-flash", "simple_query_model": "google/gemini-2.5-flash-lite"}'::jsonb,
  'AI model configuration for the chat assistant. default_model is used for complex queries, simple_query_model for basic greetings and short questions.'
)
ON CONFLICT (key) DO NOTHING;