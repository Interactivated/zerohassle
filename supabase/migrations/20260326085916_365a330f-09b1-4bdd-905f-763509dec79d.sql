ALTER TABLE public.widget_configurations
  ADD COLUMN IF NOT EXISTS ecommerce_feed_url TEXT,
  ADD COLUMN IF NOT EXISTS ecommerce_feed_recurrency TEXT DEFAULT 'manual';