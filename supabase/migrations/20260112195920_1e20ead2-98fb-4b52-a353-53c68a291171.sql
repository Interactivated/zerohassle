-- Allow support agents to read their own record in support_agents table
CREATE POLICY "Agents can view their own agent records"
ON public.support_agents
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

-- Allow support agents to view widget configurations they are assigned to
CREATE POLICY "Support agents can view assigned widgets"
ON public.widget_configurations
FOR SELECT
TO authenticated
USING (
  id IN (
    SELECT widget_id FROM public.support_agents WHERE user_id = auth.uid()
  )
);