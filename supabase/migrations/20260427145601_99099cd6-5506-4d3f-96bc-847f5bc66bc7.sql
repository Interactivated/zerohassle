-- Remove overly permissive anonymous read policy on chat_messages
DROP POLICY IF EXISTS "Anonymous users can view messages in anonymous conversations" ON public.chat_messages;

-- Replace with a scoped policy: anonymous visitors can only read messages
-- belonging to conversations tied to their own visitor_session_id
CREATE POLICY "Visitors can view messages in their own session"
ON public.chat_messages
FOR SELECT
USING (
  conversation_id IN (
    SELECT cc.id
    FROM public.chat_conversations cc
    WHERE cc.user_id IS NULL
      AND cc.visitor_session_id IS NOT NULL
      AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
  )
);