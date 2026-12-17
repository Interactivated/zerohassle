-- ==========================================
-- SECURITY FIX: Comprehensive RLS Hardening
-- ==========================================

-- 1. Fix ticket_messages INSERT policy - require ticket ownership validation for anonymous users
DROP POLICY IF EXISTS "Ticket participants can insert messages" ON public.ticket_messages;

-- Recreate with proper validation: authenticated users with widget access OR
-- anonymous users who have a verified ticket access (via visitor session validation in edge function)
-- For now, require authentication for INSERT - anonymous inserts handled via edge function
CREATE POLICY "Authenticated ticket participants can insert messages"
ON public.ticket_messages
FOR INSERT
TO authenticated
WITH CHECK (
  ticket_id IN (
    SELECT st.id FROM support_tickets st
    WHERE (
      st.widget_id IN (SELECT wc.id FROM widget_configurations wc WHERE wc.owner_user_id = auth.uid())
      OR st.widget_id IN (SELECT sa.widget_id FROM support_agents sa WHERE sa.user_id = auth.uid())
      OR st.widget_id IN (SELECT uwa.widget_id FROM user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
      OR has_role(auth.uid(), 'admin')
    )
  )
);

-- Allow system/edge functions to insert (via service role, not anonymous)
CREATE POLICY "System can insert ticket messages"
ON public.ticket_messages
FOR INSERT
TO service_role
WITH CHECK (true);

-- 2. Enable RLS on notification_logs_widget_summary view
-- Views need to be recreated to properly use RLS with security_invoker
DROP VIEW IF EXISTS public.notification_logs_widget_summary;

CREATE VIEW public.notification_logs_widget_summary
WITH (security_invoker = on) AS
SELECT 
  nl.id,
  nl.widget_id,
  nl.notification_type,
  CASE 
    WHEN nl.recipient_email IS NOT NULL AND nl.recipient_email LIKE '%@%' 
    THEN CONCAT(LEFT(nl.recipient_email, 2), '***@', SPLIT_PART(nl.recipient_email, '@', 2))
    ELSE NULL
  END as recipient_email_masked,
  CASE 
    WHEN nl.recipient_phone IS NOT NULL 
    THEN CONCAT('***-***-', RIGHT(nl.recipient_phone, 4))
    ELSE NULL
  END as recipient_phone_masked,
  nl.subject,
  nl.provider,
  nl.success,
  nl.error_message,
  nl.created_at
FROM public.notification_logs nl
WHERE nl.widget_id IN (
  SELECT wc.id 
  FROM public.widget_configurations wc 
  WHERE wc.owner_user_id = auth.uid()
)
OR has_role(auth.uid(), 'admin');

-- Grant access to view
GRANT SELECT ON public.notification_logs_widget_summary TO authenticated;

-- 3. Add additional protection to chat_messages INSERT for anonymous users
-- The current policy allows anonymous message insertion without proper validation
DROP POLICY IF EXISTS "Anonymous users can insert messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can insert chat messages" ON public.chat_messages;

-- Recreate chat_messages INSERT policies with proper validation
CREATE POLICY "Authenticated users can insert messages"
ON public.chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  conversation_id IN (
    SELECT cc.id FROM chat_conversations cc
    WHERE (
      cc.widget_id IN (SELECT wc.id FROM widget_configurations wc WHERE wc.owner_user_id = auth.uid())
      OR cc.widget_id IN (SELECT sa.widget_id FROM support_agents sa WHERE sa.user_id = auth.uid())
      OR cc.widget_id IN (SELECT uwa.widget_id FROM user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
      OR has_role(auth.uid(), 'admin')
      OR cc.user_id = auth.uid()
    )
  )
);

-- Anonymous message insertion must be handled via edge functions with proper session validation
-- Remove direct anonymous INSERT access to force edge function usage
-- Edge functions use service_role which bypasses RLS

-- 4. Add additional protection to chat_attachments for anonymous uploads
DROP POLICY IF EXISTS "Anonymous users can insert attachments" ON public.chat_attachments;

-- Only allow authenticated users to insert attachments directly
-- Anonymous uploads handled via edge functions with validation
CREATE POLICY "Authenticated users can insert attachments"
ON public.chat_attachments
FOR INSERT
TO authenticated
WITH CHECK (
  message_id IN (
    SELECT cm.id FROM chat_messages cm
    WHERE cm.conversation_id IN (
      SELECT cc.id FROM chat_conversations cc
      WHERE (
        cc.widget_id IN (SELECT wc.id FROM widget_configurations wc WHERE wc.owner_user_id = auth.uid())
        OR cc.widget_id IN (SELECT sa.widget_id FROM support_agents sa WHERE sa.user_id = auth.uid())
        OR cc.widget_id IN (SELECT uwa.widget_id FROM user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
        OR has_role(auth.uid(), 'admin')
        OR cc.user_id = auth.uid()
      )
    )
  )
);