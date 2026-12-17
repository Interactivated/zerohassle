-- Fix RLS policy for anonymous chat messages
-- The current policy checks 'user_id IS NULL AND auth.uid() IS NULL' which always fails
-- for anonymous requests since they have a JWT with session uid, not NULL

DROP POLICY IF EXISTS "Users can create messages" ON public.chat_messages;

CREATE POLICY "Users can create messages"
ON public.chat_messages
FOR INSERT
WITH CHECK (
  conversation_id IN (
    SELECT id FROM chat_conversations
    WHERE (user_id = auth.uid())
       OR (user_id IS NULL)  -- Allow messages in any anonymous conversation
  )
);