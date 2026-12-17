
-- 1) Tighten csv_knowledge_data policies: remove owner_user_id IS NULL bypass
DROP POLICY IF EXISTS "Users can view their own CSV data" ON public.csv_knowledge_data;
DROP POLICY IF EXISTS "Users can insert CSV data" ON public.csv_knowledge_data;
DROP POLICY IF EXISTS "Users can delete their own CSV data" ON public.csv_knowledge_data;

CREATE POLICY "Users can view their own CSV data"
ON public.csv_knowledge_data
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR public.user_is_agent_for_widget(auth.uid(), widget_id)
  OR public.has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can insert CSV data"
ON public.csv_knowledge_data
FOR INSERT
TO authenticated
WITH CHECK (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR public.has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can delete their own CSV data"
ON public.csv_knowledge_data
FOR DELETE
TO authenticated
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR public.has_role(auth.uid(), 'admin'::app_role)
);

-- 2) Restrict visitor session UPDATE to rating-related fields only via trigger
CREATE OR REPLACE FUNCTION public.restrict_visitor_session_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_owner boolean := false;
  v_is_agent boolean := false;
  v_is_admin boolean := false;
BEGIN
  -- Skip the restriction for staff: widget owners, assigned agents, admins, or service role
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

  -- For visitor (anon) updates, only allow rating-related columns to change
  IF NEW.widget_id          IS DISTINCT FROM OLD.widget_id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.admin_user_id   IS DISTINCT FROM OLD.admin_user_id
     OR NEW.status          IS DISTINCT FROM OLD.status
     OR NEW.agent_notes     IS DISTINCT FROM OLD.agent_notes
     OR NEW.user_email      IS DISTINCT FROM OLD.user_email
     OR NEW.user_name       IS DISTINCT FROM OLD.user_name
     OR NEW.created_at      IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Visitors may only update rating fields on support sessions';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS restrict_visitor_session_update_trg ON public.support_sessions;
CREATE TRIGGER restrict_visitor_session_update_trg
BEFORE UPDATE ON public.support_sessions
FOR EACH ROW
EXECUTE FUNCTION public.restrict_visitor_session_update();
