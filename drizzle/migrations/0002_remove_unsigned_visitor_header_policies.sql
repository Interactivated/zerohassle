-- Visitor access used to be granted by comparing chat_conversations.visitor_session_id
-- with the client-supplied, UNSIGNED "x-visitor-session-id" request header. Anyone
-- holding the public anon key could send that header straight to the Data API and
-- skip the HMAC check that the edge functions perform on "x-visitor-session-token".
--
-- The widget itself never uses that path: every visitor read/write goes through
-- edge functions (widget-get-messages, widget-send-message, ai-chat, ...) which verify
-- the signed token and then use the service role. So the header-based clauses are
-- removed; signed-in users, owners, agents, assigned users and admins keep their access.

-- chat_messages ---------------------------------------------------------------
DROP POLICY IF EXISTS "Visitors can read their own session messages" ON public.chat_messages;

DROP POLICY IF EXISTS "Users and scoped visitors can create messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can create messages in their own conversations" ON public.chat_messages;
CREATE POLICY "Users can create messages in their own conversations"
  ON public.chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    conversation_id IN (
      SELECT cc.id
      FROM public.chat_conversations cc
      WHERE cc.user_id IS NOT NULL AND cc.user_id = auth.uid()
    )
  );

-- chat_conversations ----------------------------------------------------------
DROP POLICY IF EXISTS "Users can read own conversations" ON public.chat_conversations;
CREATE POLICY "Users can read own conversations"
  ON public.chat_conversations
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR widget_id IN (
      SELECT wc.id FROM public.widget_configurations wc WHERE wc.owner_user_id = auth.uid()
    )
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

-- chat_attachments ------------------------------------------------------------
DROP POLICY IF EXISTS "Scoped attachment insert access" ON public.chat_attachments;
CREATE POLICY "Scoped attachment insert access"
  ON public.chat_attachments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    message_id IN (
      SELECT cm.id
      FROM public.chat_messages cm
      JOIN public.chat_conversations cc ON cm.conversation_id = cc.id
      WHERE (cc.user_id IS NOT NULL AND cc.user_id = auth.uid())
         OR cc.widget_id IN (SELECT wc.id FROM public.widget_configurations wc WHERE wc.owner_user_id = auth.uid())
         OR cc.widget_id IN (SELECT sa.widget_id FROM public.support_agents sa WHERE sa.user_id = auth.uid())
         OR cc.widget_id IN (SELECT uwa.widget_id FROM public.user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
         OR public.has_role(auth.uid(), 'admin'::public.app_role)
    )
  );

DROP POLICY IF EXISTS "Scoped attachment view access" ON public.chat_attachments;
CREATE POLICY "Scoped attachment view access"
  ON public.chat_attachments
  FOR SELECT
  TO authenticated
  USING (
    message_id IN (
      SELECT cm.id
      FROM public.chat_messages cm
      JOIN public.chat_conversations cc ON cm.conversation_id = cc.id
      WHERE (cc.user_id IS NOT NULL AND cc.user_id = auth.uid())
         OR cc.widget_id IN (SELECT wc.id FROM public.widget_configurations wc WHERE wc.owner_user_id = auth.uid())
         OR cc.widget_id IN (SELECT sa.widget_id FROM public.support_agents sa WHERE sa.user_id = auth.uid())
         OR cc.widget_id IN (SELECT uwa.widget_id FROM public.user_widget_assignments uwa WHERE uwa.user_id = auth.uid())
         OR public.has_role(auth.uid(), 'admin'::public.app_role)
    )
  );

-- support_sessions ------------------------------------------------------------
DROP POLICY IF EXISTS "Session visitors can rate their sessions" ON public.support_sessions;
DROP POLICY IF EXISTS "Conversation owners can rate their sessions" ON public.support_sessions;
CREATE POLICY "Conversation owners can rate their sessions"
  ON public.support_sessions
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.chat_conversations cc
      WHERE cc.id = support_sessions.conversation_id AND cc.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.chat_conversations cc
      WHERE cc.id = support_sessions.conversation_id AND cc.user_id = auth.uid()
    )
  );

-- storage: chat-attachments uploads ---------------------------------------------
DROP POLICY IF EXISTS "Scoped upload to chat-attachments" ON storage.objects;
CREATE POLICY "Scoped upload to chat-attachments"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND EXISTS (
      SELECT 1
      FROM public.chat_conversations cc
      WHERE cc.id = ((storage.foldername(objects.name))[1])::uuid
        AND (
          cc.user_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.widget_configurations wc WHERE wc.id = cc.widget_id AND wc.owner_user_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.support_agents sa WHERE sa.widget_id = cc.widget_id AND sa.user_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.user_widget_assignments uwa WHERE uwa.widget_id = cc.widget_id AND uwa.user_id = auth.uid())
          OR public.has_role(auth.uid(), 'admin'::public.app_role)
        )
    )
  );