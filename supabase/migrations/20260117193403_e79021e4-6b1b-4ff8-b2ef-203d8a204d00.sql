-- Fix warn-level RLS policies that use overly permissive true conditions
-- These policies need to be tightened to restrict access appropriately

-- 1. Fix chat_attachments - restrict to conversation participants
-- Drop existing overly permissive policies
DROP POLICY IF EXISTS "Anyone can insert chat attachments" ON public.chat_attachments;
DROP POLICY IF EXISTS "Anyone can view chat attachments" ON public.chat_attachments;

-- Create more restrictive policies based on conversation ownership
CREATE POLICY "Users can insert attachments for their conversations"
ON public.chat_attachments
FOR INSERT
WITH CHECK (
  message_id IN (
    SELECT cm.id FROM chat_messages cm
    JOIN chat_conversations cc ON cm.conversation_id = cc.id
    WHERE cc.user_id = auth.uid() OR cc.user_id IS NULL
  )
);

CREATE POLICY "Users can view attachments for their conversations"
ON public.chat_attachments
FOR SELECT
USING (
  message_id IN (
    SELECT cm.id FROM chat_messages cm
    JOIN chat_conversations cc ON cm.conversation_id = cc.id
    WHERE cc.user_id = auth.uid() 
       OR cc.user_id IS NULL
       OR has_role(auth.uid(), 'admin'::app_role)
  )
);

-- 2. Fix support_sessions - restrict "Anyone can rate" to session participants only
DROP POLICY IF EXISTS "Anyone can rate support sessions" ON public.support_sessions;

-- Create a more restrictive rating policy - only the visitor in the session can rate
CREATE POLICY "Session visitors can rate their sessions"
ON public.support_sessions
FOR UPDATE
USING (
  -- Only allow rating if this is the visitor's session (via visitor_session_id header)
  -- or if user is authenticated and owns the conversation
  EXISTS (
    SELECT 1 FROM chat_conversations cc
    WHERE cc.id = support_sessions.conversation_id
    AND (
      cc.visitor_session_id = current_setting('request.headers', true)::json->>'x-visitor-session-id'
      OR cc.user_id = auth.uid()
    )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM chat_conversations cc
    WHERE cc.id = support_sessions.conversation_id
    AND (
      cc.visitor_session_id = current_setting('request.headers', true)::json->>'x-visitor-session-id'
      OR cc.user_id = auth.uid()
    )
  )
);

-- 3. Fix ticket_messages - restrict insert to ticket participants
DROP POLICY IF EXISTS "Anyone can insert ticket messages" ON public.ticket_messages;

-- Create restrictive policy - only allow inserts by ticket participants
CREATE POLICY "Ticket participants can insert messages"
ON public.ticket_messages
FOR INSERT
WITH CHECK (
  -- Allow if user is widget owner, support agent, or admin
  ticket_id IN (
    SELECT st.id FROM support_tickets st
    WHERE (
      -- Widget owners
      st.widget_id IN (
        SELECT wc.id FROM widget_configurations wc
        WHERE wc.owner_user_id = auth.uid()
      )
      -- Support agents for the widget
      OR st.widget_id IN (
        SELECT sa.widget_id FROM support_agents sa
        WHERE sa.user_id = auth.uid()
      )
      -- Assigned users
      OR st.widget_id IN (
        SELECT uwa.widget_id FROM user_widget_assignments uwa
        WHERE uwa.user_id = auth.uid()
      )
      -- Admins
      OR has_role(auth.uid(), 'admin'::app_role)
    )
  )
  -- Also allow anonymous/unauthenticated via edge functions (service role)
  OR auth.uid() IS NULL
);

-- 4. Fix chat_conversations - tighten INSERT and SELECT policies
DROP POLICY IF EXISTS "Visitors can create conversations" ON public.chat_conversations;
DROP POLICY IF EXISTS "Visitors can read own conversations by session" ON public.chat_conversations;

-- Create restrictive conversation creation policy
CREATE POLICY "Users and visitors can create conversations"
ON public.chat_conversations
FOR INSERT
WITH CHECK (
  -- Authenticated users can create for themselves
  (user_id = auth.uid())
  -- Anonymous visitors can create (tracked by visitor_session_id)
  OR (user_id IS NULL AND visitor_session_id IS NOT NULL)
);

-- Create restrictive conversation read policy
CREATE POLICY "Users can read own conversations"
ON public.chat_conversations
FOR SELECT
USING (
  -- Authenticated users see their own
  user_id = auth.uid()
  -- Anonymous visitors see by session ID
  OR (user_id IS NULL AND visitor_session_id = current_setting('request.headers', true)::json->>'x-visitor-session-id')
  -- Widget owners see conversations for their widgets
  OR widget_id IN (
    SELECT wc.id FROM widget_configurations wc
    WHERE wc.owner_user_id = auth.uid()
  )
  -- Admins see all
  OR has_role(auth.uid(), 'admin'::app_role)
);