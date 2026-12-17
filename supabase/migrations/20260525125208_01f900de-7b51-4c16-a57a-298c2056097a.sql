ALTER TABLE public.widget_configurations
  ADD COLUMN IF NOT EXISTS position_desktop text NOT NULL DEFAULT 'bottom-right',
  ADD COLUMN IF NOT EXISTS position_mobile text NOT NULL DEFAULT 'bottom-right';

UPDATE public.widget_configurations
SET position_desktop = COALESCE(NULLIF(position, ''), 'bottom-right'),
    position_mobile  = COALESCE(NULLIF(position, ''), 'bottom-right')
WHERE position IS NOT NULL;