ALTER TABLE widget_configurations 
  ADD COLUMN IF NOT EXISTS timezone text DEFAULT 'Europe/Amsterdam',
  ADD COLUMN IF NOT EXISTS ecommerce_feed_sync_time text DEFAULT '06:00',
  ADD COLUMN IF NOT EXISTS ecommerce_feed_sync_day text;

UPDATE widget_configurations SET timezone = COALESCE(daily_recap_timezone, 'Europe/Amsterdam') WHERE timezone IS NULL OR timezone = 'Europe/Amsterdam';