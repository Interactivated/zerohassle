-- Fix infinite recursion in RLS policy for public.support_agents
-- The previous policy referenced public.support_agents inside its own USING clause,
-- which triggers: "infinite recursion detected in policy for relation support_agents".

DROP POLICY IF EXISTS "Team members can view widget agents" ON public.support_agents;

CREATE POLICY "Team members can view widget agents"
ON public.support_agents
FOR SELECT
TO authenticated
USING (
  public.user_is_assigned_to_widget(auth.uid(), widget_id)
  OR public.user_is_agent_for_widget(auth.uid(), widget_id)
  OR public.has_role(auth.uid(), 'admin'::app_role)
);
