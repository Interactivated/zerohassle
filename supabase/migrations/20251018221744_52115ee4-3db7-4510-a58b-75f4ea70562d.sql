-- Drop existing restrictive policies
DROP POLICY IF EXISTS "Authenticated users can create conversations" ON public.chat_conversations;
DROP POLICY IF EXISTS "Authenticated users can create messages" ON public.chat_messages;

-- Allow both authenticated and anonymous users to create conversations
CREATE POLICY "Users can create conversations"
ON public.chat_conversations
FOR INSERT
WITH CHECK (
  -- Authenticated users must set their own user_id
  (auth.uid() IS NOT NULL AND user_id = auth.uid())
  OR
  -- Anonymous users can create conversations with NULL user_id
  (auth.uid() IS NULL AND user_id IS NULL)
);

-- Allow both authenticated and anonymous users to create messages
CREATE POLICY "Users can create messages"
ON public.chat_messages
FOR INSERT
WITH CHECK (
  conversation_id IN (
    SELECT id FROM chat_conversations
    WHERE 
      -- User owns the conversation
      (user_id = auth.uid())
      OR
      -- Anonymous conversation (user_id is NULL)
      (user_id IS NULL AND auth.uid() IS NULL)
  )
);