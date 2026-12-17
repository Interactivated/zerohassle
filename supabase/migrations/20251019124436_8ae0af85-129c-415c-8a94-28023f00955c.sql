-- Create function to update widget limit manually
CREATE OR REPLACE FUNCTION public.admin_update_widget_limit(
  target_user_id uuid,
  new_widget_limit integer,
  admin_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Check if the caller is an admin
  IF NOT has_role(admin_user_id, 'admin'::app_role) THEN
    RAISE EXCEPTION 'Only admins can update widget limits';
  END IF;

  -- Validate widget limit
  IF new_widget_limit < 0 THEN
    RAISE EXCEPTION 'Widget limit must be a positive number';
  END IF;

  -- Update widget limit
  UPDATE public.subscriptions
  SET 
    widget_limit = new_widget_limit,
    updated_at = now()
  WHERE user_id = target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User subscription not found';
  END IF;
END;
$$;