-- Allow widget owners to view all conversations for their widgets
-- This is needed for the support dashboard to show conversations from anonymous visitors
CREATE POLICY "Widget owners can view their widget conversations"
ON public.chat_conversations
FOR SELECT
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
);