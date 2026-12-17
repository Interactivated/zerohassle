
-- Add widget variant, font, and default language columns
ALTER TABLE public.widget_configurations
  ADD COLUMN IF NOT EXISTS widget_variant text NOT NULL DEFAULT 'bubble',
  ADD COLUMN IF NOT EXISTS widget_font text NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS default_language text NOT NULL DEFAULT 'en';

-- Add comment for documentation
COMMENT ON COLUMN public.widget_configurations.widget_variant IS 'Widget launcher style: bubble (default), text-bar, or pill';
COMMENT ON COLUMN public.widget_configurations.widget_font IS 'Google Font family name for the widget UI';
COMMENT ON COLUMN public.widget_configurations.default_language IS 'Default response language for the AI assistant (ISO 639-1 code)';
