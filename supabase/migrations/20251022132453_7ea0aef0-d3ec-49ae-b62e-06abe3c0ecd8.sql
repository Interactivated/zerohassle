-- Add explicit admin policy for viewing all chat messages
-- This ensures admins can see all messages in any conversation
DROP POLICY IF EXISTS "Admins can view all messages" ON chat_messages;

CREATE POLICY "Admins can view all messages"
ON chat_messages
FOR SELECT
USING (has_role(auth.uid(), 'admin'::app_role));