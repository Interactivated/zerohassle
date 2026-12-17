-- Allow widget owners to send messages in their widget conversations
CREATE POLICY "Widget owners can send messages to their widget conversations"
ON chat_messages
FOR INSERT
WITH CHECK (
  conversation_id IN (
    SELECT chat_conversations.id
    FROM chat_conversations
    WHERE chat_conversations.widget_id IN (
      SELECT widget_configurations.id
      FROM widget_configurations
      WHERE widget_configurations.owner_user_id = auth.uid()
    )
  )
);