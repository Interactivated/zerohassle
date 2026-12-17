-- Avoid infinite recursion in support_agents RLS by using a SECURITY DEFINER helper

-- 1) Helper function: is the given user an agent for the given widget?
CREATE OR REPLACE FUNCTION public.is_support_agent_for_widget(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.support_agents sa
    WHERE sa.user_id = _user_id
      AND sa.widget_id = _widget_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_support_agent_for_widget(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_support_agent_for_widget(uuid, uuid) TO authenticated;

-- 2) Replace the recursive policy with a non-recursive one
DROP POLICY IF EXISTS "Support agents can view team members in same widget" ON public.support_agents;

CREATE POLICY "Support agents can view team members in same widget"
ON public.support_agents
FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR public.is_support_agent_for_widget(auth.uid(), widget_id)
);
