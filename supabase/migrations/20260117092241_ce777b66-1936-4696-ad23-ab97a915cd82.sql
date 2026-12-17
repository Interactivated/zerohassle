-- Update default trial period to 3 days for testing
ALTER TABLE public.subscriptions 
ALTER COLUMN trial_ends_at SET DEFAULT (now() + INTERVAL '3 days');

-- Update existing trial subscriptions to 3-day trial (for testing)
UPDATE public.subscriptions 
SET trial_ends_at = created_at + INTERVAL '3 days'
WHERE plan_type = 'trial';

-- Update the is_trial_active function (no changes needed, it already checks trial_ends_at)