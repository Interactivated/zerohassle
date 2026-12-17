-- Allow assigned users to manage support agents for their assigned widgets

-- Add SELECT policy for assigned users
CREATE POLICY "Assigned users can view support agents"
ON public.support_agents
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM user_widget_assignments 
    WHERE user_id = auth.uid()
  )
);

-- Add INSERT policy for assigned users
CREATE POLICY "Assigned users can insert support agents"
ON public.support_agents
FOR INSERT
WITH CHECK (
  widget_id IN (
    SELECT widget_id FROM user_widget_assignments 
    WHERE user_id = auth.uid()
  )
);

-- Add DELETE policy for assigned users
CREATE POLICY "Assigned users can delete support agents"
ON public.support_agents
FOR DELETE
USING (
  widget_id IN (
    SELECT widget_id FROM user_widget_assignments 
    WHERE user_id = auth.uid()
  )
);