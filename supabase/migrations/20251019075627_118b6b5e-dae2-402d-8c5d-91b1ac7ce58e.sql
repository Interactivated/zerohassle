-- Update subscriptions table to support three plan types with proper constraints
ALTER TABLE public.subscriptions 
  DROP CONSTRAINT IF EXISTS subscriptions_plan_type_check;

-- Add constraint to ensure only valid plan types
ALTER TABLE public.subscriptions 
  ADD CONSTRAINT subscriptions_plan_type_check 
  CHECK (plan_type IN ('free', 'pro', 'plus'));

-- Update widget_limit defaults based on plan type (will be enforced in application logic)
-- Free: 1 widget, Pro: 3 widgets, Plus: unlimited (9999)

-- Create or replace function to get plan features
CREATE OR REPLACE FUNCTION public.get_plan_features(user_uuid uuid)
RETURNS TABLE (
  plan_type text,
  widget_limit integer,
  can_contact_human boolean,
  has_advanced_support boolean
) 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    COALESCE(s.plan_type, 'free') as plan_type,
    CASE 
      WHEN COALESCE(s.plan_type, 'free') = 'free' THEN 1
      WHEN COALESCE(s.plan_type, 'free') = 'pro' THEN 3
      WHEN COALESCE(s.plan_type, 'free') = 'plus' THEN 9999
      ELSE 1
    END as widget_limit,
    CASE 
      WHEN COALESCE(s.plan_type, 'free') IN ('pro', 'plus') THEN true
      ELSE false
    END as can_contact_human,
    CASE 
      WHEN COALESCE(s.plan_type, 'free') = 'plus' THEN true
      ELSE false
    END as has_advanced_support
  FROM public.subscriptions s
  WHERE s.user_id = user_uuid
  LIMIT 1;
END;
$$;

-- Function for admins to update user plans
CREATE OR REPLACE FUNCTION public.admin_update_user_plan(
  target_user_id uuid,
  new_plan_type text,
  admin_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Check if the caller is an admin
  IF NOT has_role(admin_user_id, 'admin'::app_role) THEN
    RAISE EXCEPTION 'Only admins can update user plans';
  END IF;

  -- Validate plan type
  IF new_plan_type NOT IN ('free', 'pro', 'plus') THEN
    RAISE EXCEPTION 'Invalid plan type. Must be free, pro, or plus';
  END IF;

  -- Update or insert subscription
  INSERT INTO public.subscriptions (user_id, plan_type, widget_limit, status)
  VALUES (
    target_user_id,
    new_plan_type,
    CASE 
      WHEN new_plan_type = 'free' THEN 1
      WHEN new_plan_type = 'pro' THEN 3
      WHEN new_plan_type = 'plus' THEN 9999
      ELSE 1
    END,
    'active'
  )
  ON CONFLICT (user_id)
  DO UPDATE SET
    plan_type = EXCLUDED.plan_type,
    widget_limit = EXCLUDED.widget_limit,
    updated_at = now();
END;
$$;