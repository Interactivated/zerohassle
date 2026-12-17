-- Add trial_ends_at column to subscriptions table
ALTER TABLE public.subscriptions 
ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMP WITH TIME ZONE;

-- Update existing rows to set trial_ends_at based on created_at
UPDATE public.subscriptions 
SET trial_ends_at = created_at + INTERVAL '30 days'
WHERE trial_ends_at IS NULL;

-- Add default for new rows
ALTER TABLE public.subscriptions 
ALTER COLUMN trial_ends_at SET DEFAULT (now() + INTERVAL '30 days');

-- Create function to check if trial is active
CREATE OR REPLACE FUNCTION public.is_trial_active(subscription_row subscriptions)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN subscription_row.plan_type = 'trial' 
    AND subscription_row.trial_ends_at > now();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;