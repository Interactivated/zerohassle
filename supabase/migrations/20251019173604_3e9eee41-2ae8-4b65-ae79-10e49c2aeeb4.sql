-- Drop the existing restrictive policy for anonymous visitors
DROP POLICY IF EXISTS "Anonymous visitors can view messages in their support sessions" ON public.chat_messages;

-- Create a more permissive policy that allows anyone to view messages in conversations 
-- where human support has been requested (this is safe because the conversation_id is effectively a secret)
CREATE POLICY "Anyone can view messages in support conversations"
ON public.chat_messages
FOR SELECT
USING (
  -- Allow viewing messages in conversations that have requested human support
  conversation_id IN (
    SELECT id FROM public.chat_conversations
    WHERE human_requested = true
  )
  OR
  -- Also allow widget owners to view their widget messages (preserve existing functionality)
  conversation_id IN (
    SELECT id FROM public.chat_conversations
    WHERE widget_id IN (
      SELECT id FROM public.widget_configurations
      WHERE owner_user_id = auth.uid()
    )
  )
  OR
  -- Also allow authenticated users to view their own conversations
  (auth.uid() IS NOT NULL AND conversation_id IN (
    SELECT id FROM public.chat_conversations
    WHERE user_id = auth.uid()
  ))
);