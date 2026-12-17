-- Allow users assigned via user_widget_assignments to see the widget configuration
-- (needed for the assigned user's /widget dashboard list)

DROP POLICY IF EXISTS "Assigned users can view assigned widgets" ON public.widget_configurations;

CREATE POLICY "Assigned users can view assigned widgets"
ON public.widget_configurations
FOR SELECT
USING (
  user_is_assigned_to_widget(auth.uid(), id)
);
