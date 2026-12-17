-- Allow widget owners to view all messages in conversations for their widgets
-- This is needed for the support dashboard to show full chat history
CREATE POLICY "Widget owners can view their widget messages"
ON public.chat_messages
FOR SELECT
USING (
  conversation_id IN (
    SELECT id FROM public.chat_conversations
    WHERE widget_id IN (
      SELECT id FROM public.widget_configurations
      WHERE owner_user_id = auth.uid()
    )
  )
);

-- Allow widget owners to send messages in active support sessions for their widgets
-- This allows human agents to respond to support requests
CREATE POLICY "Widget owners can send messages in support sessions"
ON public.chat_messages
FOR INSERT
WITH CHECK (
  conversation_id IN (
    SELECT conversation_id FROM public.support_sessions
    WHERE widget_id IN (
      SELECT id FROM public.widget_configurations
      WHERE owner_user_id = auth.uid()
    )
    AND status IN ('pending', 'active')
  )
);