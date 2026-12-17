-- Add RLS policies for assigned users (user_widget_assignments) to have full agent capabilities

-- 1. chat_conversations: Allow assigned users to view conversations for their widgets
CREATE POLICY "Assigned users can view their widget conversations"
ON public.chat_conversations
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments
    WHERE user_id = auth.uid()
  )
);

-- 2. support_sessions: Allow assigned users to view support sessions for their widgets
CREATE POLICY "Assigned users can view their widget support sessions"
ON public.support_sessions
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments
    WHERE user_id = auth.uid()
  )
);

-- 3. support_sessions: Allow assigned users to update support sessions for their widgets
CREATE POLICY "Assigned users can update their widget support sessions"
ON public.support_sessions
FOR UPDATE
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments
    WHERE user_id = auth.uid()
  )
);

-- 4. chat_messages: Allow assigned users to view messages for their widget conversations
CREATE POLICY "Assigned users can view their widget messages"
ON public.chat_messages
FOR SELECT
USING (
  conversation_id IN (
    SELECT cc.id FROM public.chat_conversations cc
    JOIN public.user_widget_assignments uwa ON cc.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
);

-- 5. chat_messages: Allow assigned users to insert messages in their widget conversations
CREATE POLICY "Assigned users can send messages in their widget conversations"
ON public.chat_messages
FOR INSERT
WITH CHECK (
  conversation_id IN (
    SELECT cc.id FROM public.chat_conversations cc
    JOIN public.user_widget_assignments uwa ON cc.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
);

-- 6. chat_messages: Allow assigned users to update message read status
CREATE POLICY "Assigned users can update message read status"
ON public.chat_messages
FOR UPDATE
USING (
  conversation_id IN (
    SELECT cc.id FROM public.chat_conversations cc
    JOIN public.user_widget_assignments uwa ON cc.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
)
WITH CHECK (
  conversation_id IN (
    SELECT cc.id FROM public.chat_conversations cc
    JOIN public.user_widget_assignments uwa ON cc.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
);

-- 7. support_tickets: Allow assigned users to view tickets for their widgets
CREATE POLICY "Assigned users can view their widget tickets"
ON public.support_tickets
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments
    WHERE user_id = auth.uid()
  )
);

-- 8. support_tickets: Allow assigned users to update tickets for their widgets
CREATE POLICY "Assigned users can update their widget tickets"
ON public.support_tickets
FOR UPDATE
USING (
  widget_id IN (
    SELECT widget_id FROM public.user_widget_assignments
    WHERE user_id = auth.uid()
  )
);

-- 9. ticket_messages: Allow assigned users to view ticket messages
CREATE POLICY "Assigned users can view ticket messages"
ON public.ticket_messages
FOR SELECT
USING (
  ticket_id IN (
    SELECT st.id FROM public.support_tickets st
    JOIN public.user_widget_assignments uwa ON st.widget_id = uwa.widget_id
    WHERE uwa.user_id = auth.uid()
  )
);