-- Drop the 6 overlapping SELECT policies on chat_messages
DROP POLICY IF EXISTS "Admins can view all messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Assigned users can view their widget messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Support agents can view their widget messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can view messages from their widgets or conversations" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can view own messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Visitors can view messages in their own session" ON public.chat_messages;
DROP POLICY IF EXISTS "Widget owners can view their widget messages" ON public.chat_messages;

-- Consolidated SELECT policy for authenticated users
-- Uses (SELECT auth.uid()) so it's evaluated once per query (initplan), not per row.
CREATE POLICY "Authorized users can read widget messages"
ON public.chat_messages
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.chat_conversations cc
    WHERE cc.id = chat_messages.conversation_id
      AND (
           public.is_admin((SELECT auth.uid()))
        OR cc.user_id = (SELECT auth.uid())
        OR public.user_owns_widget((SELECT auth.uid()), cc.widget_id)
        OR public.user_is_agent_for_widget((SELECT auth.uid()), cc.widget_id)
        OR public.user_is_assigned_to_widget((SELECT auth.uid()), cc.widget_id)
      )
  )
);

-- Visitor SELECT policy: anon + authenticated, matched on x-visitor-session-id header.
CREATE POLICY "Visitors can read their own session messages"
ON public.chat_messages
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.chat_conversations cc
    WHERE cc.id = chat_messages.conversation_id
      AND cc.user_id IS NULL
      AND cc.visitor_session_id IS NOT NULL
      AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
  )
);

-- Supporting index for the visitor RLS branch
CREATE INDEX IF NOT EXISTS idx_chat_conversations_visitor_session_id
  ON public.chat_conversations(visitor_session_id)
  WHERE visitor_session_id IS NOT NULL;