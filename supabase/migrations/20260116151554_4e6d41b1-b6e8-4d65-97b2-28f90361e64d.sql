-- Create a function to auto-register widget owner as a support agent
CREATE OR REPLACE FUNCTION public.handle_widget_owner_as_agent()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner_email TEXT;
BEGIN
  -- Only proceed if owner_user_id is set
  IF NEW.owner_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Get the owner's email from auth.users
  SELECT email INTO owner_email
  FROM auth.users
  WHERE id = NEW.owner_user_id;

  -- If we found the email and there's no existing support_agent record for this user+widget, create one
  IF owner_email IS NOT NULL THEN
    INSERT INTO public.support_agents (user_id, widget_id, email, name, password_change_required)
    VALUES (
      NEW.owner_user_id,
      NEW.id,
      owner_email,
      COALESCE(SPLIT_PART(owner_email, '@', 1), 'Widget Owner'),
      false
    )
    ON CONFLICT (user_id, widget_id) DO NOTHING; -- Don't error if already exists
  END IF;

  RETURN NEW;
END;
$$;

-- Create trigger for new widget creation
DROP TRIGGER IF EXISTS on_widget_created_register_owner ON public.widget_configurations;
CREATE TRIGGER on_widget_created_register_owner
  AFTER INSERT ON public.widget_configurations
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_widget_owner_as_agent();

-- Create trigger for ownership changes
DROP TRIGGER IF EXISTS on_widget_owner_changed_register_owner ON public.widget_configurations;
CREATE TRIGGER on_widget_owner_changed_register_owner
  AFTER UPDATE OF owner_user_id ON public.widget_configurations
  FOR EACH ROW
  WHEN (OLD.owner_user_id IS DISTINCT FROM NEW.owner_user_id)
  EXECUTE FUNCTION public.handle_widget_owner_as_agent();

-- Add unique constraint if not exists (for ON CONFLICT to work)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint 
    WHERE conname = 'support_agents_user_widget_unique'
  ) THEN
    ALTER TABLE public.support_agents 
    ADD CONSTRAINT support_agents_user_widget_unique UNIQUE (user_id, widget_id);
  END IF;
EXCEPTION WHEN duplicate_object THEN
  NULL; -- Constraint already exists
END $$;