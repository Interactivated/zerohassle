ALTER TABLE public.widget_configurations 
ADD COLUMN IF NOT EXISTS staging_domains text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.widget_configurations.staging_domains IS 'List of domains that should load the canary widget version. All other authorized domains load the live/stable version.';