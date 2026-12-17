-- Allow anonymous visitors to view messages in their active support sessions
-- This policy enables real-time chat between visitors (anonymous) and support agents

CREATE POLICY "Anonymous visitors can view messages in their support sessions"
ON public.chat_messages
FOR SELECT
USING (
  -- Allow if conversation is part of an active support session
  conversation_id IN (
    SELECT conversation_id 
    FROM public.support_sessions 
    WHERE status IN ('pending', 'active')
  )
);