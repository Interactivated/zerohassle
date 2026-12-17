ALTER TABLE public.widget_configurations ADD COLUMN IF NOT EXISTS brand_disclosure text NOT NULL DEFAULT 'hidden';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'widget_configurations_brand_disclosure_chk') THEN
    ALTER TABLE public.widget_configurations ADD CONSTRAINT widget_configurations_brand_disclosure_chk
      CHECK (brand_disclosure IN ('hidden','on_request','open'));
  END IF;
END $$;
UPDATE public.widget_configurations SET white_label = true, brand_disclosure = 'on_request' WHERE domain = 'your-domain.example' AND brand_disclosure <> 'on_request';
UPDATE public.widget_configurations SET brand_disclosure = 'open' WHERE white_label = false AND brand_disclosure <> 'open';