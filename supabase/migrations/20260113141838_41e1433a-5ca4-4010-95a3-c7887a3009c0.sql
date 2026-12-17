-- Add UPDATE policy for support agents to mark messages as read
CREATE POLICY "Support agents can update message read status"
ON public.chat_messages
FOR UPDATE
USING (
  conversation_id IN (
    SELECT cc.id
    FROM chat_conversations cc
    JOIN support_agents sa ON cc.widget_id = sa.widget_id
    WHERE sa.user_id = auth.uid()
  )
)
WITH CHECK (
  conversation_id IN (
    SELECT cc.id
    FROM chat_conversations cc
    JOIN support_agents sa ON cc.widget_id = sa.widget_id
    WHERE sa.user_id = auth.uid()
  )
);

-- Add UPDATE policy for widget owners to mark messages as read
CREATE POLICY "Widget owners can update message read status"
ON public.chat_messages
FOR UPDATE
USING (
  conversation_id IN (
    SELECT cc.id
    FROM chat_conversations cc
    JOIN widget_configurations wc ON cc.widget_id = wc.id
    WHERE wc.owner_user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
)
WITH CHECK (
  conversation_id IN (
    SELECT cc.id
    FROM chat_conversations cc
    JOIN widget_configurations wc ON cc.widget_id = wc.id
    WHERE wc.owner_user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);