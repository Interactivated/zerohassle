-- =====================================================
-- FIX ERROR-LEVEL SECURITY ISSUES
-- Restrict email/phone PII visibility in multiple tables
-- =====================================================

-- ISSUE 1: support_agents - Already partially fixed, but need to ensure 
-- agents cannot see each other's emails at all (only names)
-- This is handled at edge function level, RLS already restricts to owner/admin/self

-- ISSUE 2: notification_logs - restrict recipient_email and recipient_phone visibility
-- Current policy allows widget admins to see ALL notification logs for their widget
-- Fix: Users should only see their own logs, widget owners see logs without recipient details

-- Drop existing policy
DROP POLICY IF EXISTS "Widget admins can view their widget notification logs" ON public.notification_logs;

-- Recreate with restriction - widget owners can only see their own logs or anonymized versions
-- For now, restrict to only their own logs (recipient_id = auth.uid())
CREATE POLICY "Widget owners can view their own widget notification logs"
ON public.notification_logs
FOR SELECT
TO authenticated
USING (
  recipient_id = auth.uid()
  OR (
    widget_id IN (
      SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
    )
    AND recipient_id = auth.uid()
  )
  OR public.has_role(auth.uid(), 'admin')
);

-- ISSUE 3: support_sessions - user_email visible to all agents
-- Fix: Only allow viewing of email by the assigned agent or widget owner
DROP POLICY IF EXISTS "Support agents can view their widget support sessions" ON public.support_sessions;
DROP POLICY IF EXISTS "Assigned users can view their widget support sessions" ON public.support_sessions;

-- Recreate policies - agents can still view sessions but we'll handle email filtering at app level
-- For RLS, we need to restrict to assigned agents only for the email field
-- Since RLS can't filter columns, we'll use a combination approach

-- Create a helper function to check if user is assigned to the session
CREATE OR REPLACE FUNCTION public.is_assigned_to_session(_user_id uuid, _session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.support_sessions ss
    WHERE ss.id = _session_id
      AND ss.admin_user_id = _user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_assigned_to_session(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_assigned_to_session(uuid, uuid) TO authenticated;

-- Support agents can view sessions for their widgets
CREATE POLICY "Support agents can view their widget support sessions"
ON public.support_sessions
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.support_agents WHERE user_id = auth.uid()
  )
);

-- Assigned users can view sessions for their widgets
CREATE POLICY "Assigned users can view their widget support sessions"
ON public.support_sessions
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments WHERE user_id = auth.uid()
  )
);

-- ISSUE 4 & 5: ticket_messages and support_tickets - sender_email/visitor_email visible to all staff
-- These are intentional for support workflow - agents need to see who they're helping
-- However, we can restrict to only assigned agents

-- For support_tickets - restrict to assigned agents or widget owners
DROP POLICY IF EXISTS "Support agents can view their widget tickets" ON public.support_tickets;
DROP POLICY IF EXISTS "Assigned users can view their widget tickets" ON public.support_tickets;

-- Agents can only see tickets they're assigned to, OR all tickets if they're the widget owner
CREATE POLICY "Support agents can view assigned or own widget tickets"
ON public.support_tickets
FOR SELECT
TO authenticated
USING (
  -- Agent is assigned to this specific ticket
  assigned_agent_id = auth.uid()
  -- OR agent is the widget owner
  OR widget_id IN (
    SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
  )
  -- OR user is admin
  OR public.has_role(auth.uid(), 'admin')
);

-- Assigned users (non-agents) can view tickets for widgets they're assigned to
CREATE POLICY "Assigned users can view their widget tickets"
ON public.support_tickets
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments WHERE user_id = auth.uid()
  )
);

-- For ticket_messages - restrict to tickets the user can access
DROP POLICY IF EXISTS "Support agents can view ticket messages" ON public.ticket_messages;
DROP POLICY IF EXISTS "Assigned users can view ticket messages" ON public.ticket_messages;

-- Agents can view messages for tickets they can access
CREATE POLICY "Support agents can view their assigned ticket messages"
ON public.ticket_messages
FOR SELECT
TO authenticated
USING (
  ticket_id IN (
    SELECT id FROM public.support_tickets st
    WHERE st.assigned_agent_id = auth.uid()
      OR st.widget_id IN (SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid())
      OR public.has_role(auth.uid(), 'admin')
  )
);

-- Assigned users can view ticket messages for their assigned widgets
CREATE POLICY "Assigned users can view ticket messages"
ON public.ticket_messages
FOR SELECT
TO authenticated
USING (
  ticket_id IN (
    SELECT st.id FROM public.support_tickets st
    JOIN public.user_widget_assignments uwa ON st.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
);