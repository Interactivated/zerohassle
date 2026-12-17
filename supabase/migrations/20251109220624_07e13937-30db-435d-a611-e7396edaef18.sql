-- Fix the overly permissive RLS policy that allows anyone to view support conversations
-- This was allowing users to see messages from other widgets' support conversations

-- Drop the problematic policy
DROP POLICY IF EXISTS "Anyone can view messages in support conversations" ON chat_messages;

-- Create a more secure policy that only allows viewing messages if:
-- 1. User owns the widget associated with the conversation, OR
-- 2. User is a support agent for that widget, OR  
-- 3. User created the conversation (as the end customer), OR
-- 4. User is an admin
CREATE POLICY "Users can view messages from their widgets or conversations"
ON chat_messages
FOR SELECT
TO authenticated
USING (
  -- User owns the widget
  conversation_id IN (
    SELECT cc.id 
    FROM chat_conversations cc
    JOIN widget_configurations wc ON cc.widget_id = wc.id
    WHERE wc.owner_user_id = auth.uid()
  )
  OR
  -- User is a support agent for the widget
  conversation_id IN (
    SELECT cc.id
    FROM chat_conversations cc
    JOIN support_agents sa ON cc.widget_id = sa.widget_id
    WHERE sa.user_id = auth.uid()
  )
  OR
  -- User created the conversation
  conversation_id IN (
    SELECT id FROM chat_conversations WHERE user_id = auth.uid()
  )
  OR
  -- User is an admin
  has_role(auth.uid(), 'admin'::app_role)
);