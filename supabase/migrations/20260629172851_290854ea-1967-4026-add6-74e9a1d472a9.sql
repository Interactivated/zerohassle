CREATE OR REPLACE FUNCTION public.restrict_visitor_session_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_owner boolean := false;
  v_is_agent boolean := false;
  v_is_admin boolean := false;
BEGIN
  -- Backend functions use the service role after they have already performed
  -- explicit authorization checks. Allow those trusted writes through so
  -- support agents can join/reopen sessions without weakening visitor access.
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.widget_configurations wc
      WHERE wc.id = NEW.widget_id AND wc.owner_user_id = auth.uid()
    ) INTO v_is_owner;

    SELECT public.user_is_agent_for_widget(auth.uid(), NEW.widget_id) INTO v_is_agent;
    SELECT public.has_role(auth.uid(), 'admin'::app_role) INTO v_is_admin;

    IF v_is_owner OR v_is_agent OR v_is_admin THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.widget_id          IS DISTINCT FROM OLD.widget_id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.admin_user_id   IS DISTINCT FROM OLD.admin_user_id
     OR NEW.status          IS DISTINCT FROM OLD.status
     OR NEW.agent_notes     IS DISTINCT FROM OLD.agent_notes
     OR NEW.user_email      IS DISTINCT FROM OLD.user_email
     OR NEW.created_at      IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Visitors may only update rating fields on support sessions';
  END IF;

  RETURN NEW;
END;
$function$;