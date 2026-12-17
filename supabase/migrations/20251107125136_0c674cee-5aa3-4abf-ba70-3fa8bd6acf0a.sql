-- Allow anonymous widget users to view messages in their conversations
-- This is needed because the ChatWidget runs without authentication on external sites
CREATE POLICY "Anonymous users can view messages in anonymous conversations"
ON public.chat_messages
FOR SELECT
USING (
  conversation_id IN (
    SELECT id FROM chat_conversations 
    WHERE user_id IS NULL
  )
);