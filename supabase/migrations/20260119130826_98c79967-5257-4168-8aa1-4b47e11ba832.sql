-- ============================================================
-- SECURITY FIX: Error-level security issues remediation
-- ============================================================

-- ------------------------------------------------------------
-- FIX 1: Make agent-avatars bucket private
-- This prevents public enumeration of agent profile photos
-- ------------------------------------------------------------

-- Update the bucket to be private
UPDATE storage.buckets 
SET public = false 
WHERE id = 'agent-avatars';

-- Drop the public access policy
DROP POLICY IF EXISTS "Agent avatars are publicly accessible" ON storage.objects;

-- Create policy: Agents can view their own avatar
CREATE POLICY "Agents view own avatar"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'agent-avatars' 
  AND (storage.foldername(storage.objects.name))[1] = auth.uid()::text
);

-- Create policy: Widget owners can view their agents' avatars
CREATE POLICY "Owners view widget agent avatars"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'agent-avatars'
  AND EXISTS (
    SELECT 1 FROM support_agents sa
    JOIN widget_configurations wc ON sa.widget_id = wc.id
    WHERE sa.user_id::text = (storage.foldername(storage.objects.name))[1]
    AND wc.owner_user_id = auth.uid()
  )
);

-- Create policy: Team members (other agents in same widget) can view agent avatars
CREATE POLICY "Team members view agent avatars"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'agent-avatars'
  AND EXISTS (
    SELECT 1 FROM support_agents sa1
    JOIN support_agents sa2 ON sa1.widget_id = sa2.widget_id
    WHERE sa2.user_id::text = (storage.foldername(storage.objects.name))[1]
    AND sa1.user_id = auth.uid()
  )
);

-- Create policy: Admins can view all agent avatars
CREATE POLICY "Admins view all agent avatars"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'agent-avatars'
  AND has_role(auth.uid(), 'admin'::app_role)
);

-- ------------------------------------------------------------
-- FIX 2: Tighten notification_logs access
-- Prevent access to logs with NULL recipient_id and add widget-scoping
-- ------------------------------------------------------------

-- Drop existing policies
DROP POLICY IF EXISTS "Users can view their own notification logs" ON notification_logs;
DROP POLICY IF EXISTS "Admins can view all notification logs" ON notification_logs;
DROP POLICY IF EXISTS "Edge functions can insert notification logs" ON notification_logs;

-- Create stricter policy: Users can only view their own logs where recipient_id matches
CREATE POLICY "Users can view their own notification logs"
ON notification_logs
FOR SELECT TO authenticated
USING (
  recipient_id IS NOT NULL 
  AND recipient_id = auth.uid()
);

-- Widget owners can view notification logs for their widgets
CREATE POLICY "Widget owners can view widget notification logs"
ON notification_logs
FOR SELECT TO authenticated
USING (
  widget_id IN (
    SELECT id FROM widget_configurations 
    WHERE owner_user_id = auth.uid()
  )
);

-- Admins can view all notification logs
CREATE POLICY "Admins can view all notification logs"
ON notification_logs
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
);

-- Edge functions can insert notification logs (from service role or when recipient matches)
CREATE POLICY "Edge functions can insert notification logs"
ON notification_logs
FOR INSERT
WITH CHECK (
  (auth.uid() IS NULL) -- Service role / edge functions
  OR (recipient_id = auth.uid()) -- User can create their own log
  OR has_role(auth.uid(), 'admin'::app_role) -- Admins can insert
);

-- ------------------------------------------------------------
-- FIX 3: Add team-member agent viewing policy
-- Support agents on same widget can see each other's basic info
-- This is needed for livechat team visibility but is properly scoped
-- ------------------------------------------------------------

-- Add policy for team members to view other agents on same widget
DROP POLICY IF EXISTS "Team members can view widget agents" ON support_agents;

CREATE POLICY "Team members can view widget agents"
ON support_agents
FOR SELECT TO authenticated
USING (
  -- Agent is on the same widget as the current user
  widget_id IN (
    SELECT sa.widget_id FROM support_agents sa
    WHERE sa.user_id = auth.uid()
  )
);