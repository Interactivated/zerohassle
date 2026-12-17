-- Fix support_tickets policy - agents need to see all widget tickets to pick them up
-- The email filtering must happen at the application/edge function level

DROP POLICY IF EXISTS "Support agents can view assigned or own widget tickets" ON public.support_tickets;

-- Agents can view all tickets for their widget (needed for ticket queue workflow)
-- Email field filtering will be handled at application level
CREATE POLICY "Support agents can view their widget tickets"
ON public.support_tickets
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.support_agents WHERE user_id = auth.uid()
  )
);

-- Also fix notification_logs - widget owners should see all logs for their widget (for debugging)
-- but we'll handle PII filtering at application level
DROP POLICY IF EXISTS "Widget owners can view their own widget notification logs" ON public.notification_logs;

CREATE POLICY "Widget owners can view their widget notification logs"
ON public.notification_logs
FOR SELECT
TO authenticated
USING (
  recipient_id = auth.uid()
  OR widget_id IN (
    SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
  )
  OR public.has_role(auth.uid(), 'admin')
);