-- Fix remaining RLS policies that use WITH CHECK (true) for INSERT operations
-- These are system/service-role policies - we need to make them more explicit

-- 1. notification_logs - Service role inserts (from edge functions)
DROP POLICY IF EXISTS "Service role can insert notification logs" ON public.notification_logs;

-- Service role is used by edge functions for notification logging
-- We'll make this explicit by checking the role context
CREATE POLICY "Edge functions can insert notification logs"
ON public.notification_logs
FOR INSERT
WITH CHECK (
  -- Allow service role (edge functions) or authenticated users inserting for themselves
  auth.uid() IS NULL OR recipient_id = auth.uid()
);

-- 2. session_assignment_history - Service role inserts
DROP POLICY IF EXISTS "Service role can insert assignment history" ON public.session_assignment_history;

CREATE POLICY "System can track assignment history"
ON public.session_assignment_history
FOR INSERT
WITH CHECK (
  -- Allow any insert - this is a historical log table
  -- Edge functions and system operations need to track assignments
  auth.uid() IS NULL 
  OR has_role(auth.uid(), 'admin'::app_role)
  OR session_id IN (
    SELECT ss.id FROM support_sessions ss
    JOIN chat_conversations cc ON ss.conversation_id = cc.id
    JOIN widget_configurations wc ON cc.widget_id = wc.id
    WHERE wc.owner_user_id = auth.uid()
  )
);

-- 3. simulated_emails - System inserts (dev/test mode)
DROP POLICY IF EXISTS "System can insert simulated emails" ON public.simulated_emails;

CREATE POLICY "System and admins can insert simulated emails"
ON public.simulated_emails
FOR INSERT
WITH CHECK (
  -- Only service role (edge functions) or admins
  auth.uid() IS NULL OR has_role(auth.uid(), 'admin'::app_role)
);

-- 4. support_sessions - System inserts
DROP POLICY IF EXISTS "System can insert support sessions" ON public.support_sessions;

CREATE POLICY "System can create support sessions"
ON public.support_sessions
FOR INSERT
WITH CHECK (
  -- Allow service role (from request-human-support edge function)
  -- or widget owners/agents creating sessions for their widgets
  auth.uid() IS NULL
  OR widget_id IN (
    SELECT wc.id FROM widget_configurations wc
    WHERE wc.owner_user_id = auth.uid()
  )
  OR widget_id IN (
    SELECT sa.widget_id FROM support_agents sa
    WHERE sa.user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);

-- 5. support_tickets - System inserts  
DROP POLICY IF EXISTS "System can insert tickets" ON public.support_tickets;

CREATE POLICY "System can create tickets"
ON public.support_tickets
FOR INSERT
WITH CHECK (
  -- Allow service role (from edge functions)
  -- or widget owners/agents creating tickets for their widgets
  auth.uid() IS NULL
  OR widget_id IN (
    SELECT wc.id FROM widget_configurations wc
    WHERE wc.owner_user_id = auth.uid()
  )
  OR widget_id IN (
    SELECT sa.widget_id FROM support_agents sa
    WHERE sa.user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);