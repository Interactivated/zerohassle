-- Drop overly permissive policies
DROP POLICY IF EXISTS "Users can view attachments for their conversations" ON public.chat_attachments;
DROP POLICY IF EXISTS "Users can insert attachments for their conversations" ON public.chat_attachments;

-- Scoped SELECT policy: visitor session check for anonymous conversations
CREATE POLICY "Scoped attachment view access"
ON public.chat_attachments
FOR SELECT
USING (
  message_id IN (
    SELECT cm.id
    FROM chat_messages cm
    JOIN chat_conversations cc ON cm.conversation_id = cc.id
    WHERE
      -- Authenticated conversation owner
      (cc.user_id IS NOT NULL AND cc.user_id = auth.uid())
      -- Anonymous visitor with matching session
      OR (
        cc.user_id IS NULL
        AND cc.visitor_session_id IS NOT NULL
        AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
      )
      -- Widget owner
      OR cc.widget_id IN (SELECT wc.id FROM widget_configurations wc WHERE wc.owner_user_id = auth.uid())
      -- Support agent for the widget
      OR cc.widget_id IN (SELECT sa.widget_id FROM support_agents sa WHERE sa.user_id = auth.uid())
      -- Assigned team member
      OR cc.widget_id IN (SELECT uwa.widget_id FROM user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
      -- Admin
      OR has_role(auth.uid(), 'admin'::app_role)
  )
);

-- Scoped INSERT policy mirroring the same access rules
CREATE POLICY "Scoped attachment insert access"
ON public.chat_attachments
FOR INSERT
WITH CHECK (
  message_id IN (
    SELECT cm.id
    FROM chat_messages cm
    JOIN chat_conversations cc ON cm.conversation_id = cc.id
    WHERE
      (cc.user_id IS NOT NULL AND cc.user_id = auth.uid())
      OR (
        cc.user_id IS NULL
        AND cc.visitor_session_id IS NOT NULL
        AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
      )
      OR cc.widget_id IN (SELECT wc.id FROM widget_configurations wc WHERE wc.owner_user_id = auth.uid())
      OR cc.widget_id IN (SELECT sa.widget_id FROM support_agents sa WHERE sa.user_id = auth.uid())
      OR cc.widget_id IN (SELECT uwa.widget_id FROM user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
      OR has_role(auth.uid(), 'admin'::app_role)
  )
);