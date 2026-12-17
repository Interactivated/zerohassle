-- Add RLS policy for support agents to view conversations for their widgets
CREATE POLICY "Support agents can view their widget conversations"
ON public.chat_conversations
FOR SELECT
USING (
  widget_id IN (
    SELECT sa.widget_id 
    FROM public.support_agents sa 
    WHERE sa.user_id = auth.uid()
  )
);