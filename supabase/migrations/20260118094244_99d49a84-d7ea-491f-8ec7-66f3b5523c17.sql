-- Drop the overly permissive policy
DROP POLICY IF EXISTS "Support agents can view team members" ON public.support_agents;

-- Create a new policy that restricts visibility to agents within the same widget(s)
-- An agent can only see other agents who share at least one widget assignment with them
CREATE POLICY "Support agents can view team members in same widget"
ON public.support_agents
FOR SELECT
TO authenticated
USING (
  -- Agent can see themselves
  user_id = auth.uid()
  OR
  -- Agent can see other agents who share at least one widget
  EXISTS (
    SELECT 1 
    FROM public.support_agents my_widgets
    WHERE my_widgets.user_id = auth.uid()
      AND my_widgets.widget_id = support_agents.widget_id
  )
);