-- Upgrade Example Owner user (owner@example.com) to PLUS plan for testing
-- First, get the user_id from auth.users
UPDATE public.subscriptions
SET 
  plan_type = 'plus',
  widget_limit = 9999,
  status = 'active',
  updated_at = now()
WHERE user_id = '55768e65-a3fe-4391-9c32-74f5e0519c2d';

-- If subscription doesn't exist, insert it
INSERT INTO public.subscriptions (user_id, plan_type, widget_limit, status)
VALUES ('55768e65-a3fe-4391-9c32-74f5e0519c2d', 'plus', 9999, 'active')
ON CONFLICT (user_id) DO UPDATE
SET 
  plan_type = 'plus',
  widget_limit = 9999,
  status = 'active',
  updated_at = now();