-- Fix RLS policies for chat_conversations table
-- Remove public access policy
DROP POLICY IF EXISTS "Anyone can view conversations" ON public.chat_conversations;
DROP POLICY IF EXISTS "Anyone can create conversations" ON public.chat_conversations;

-- Add user-scoped policies
CREATE POLICY "Users can view own conversations"
ON public.chat_conversations
FOR SELECT
USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated users can create conversations"
ON public.chat_conversations
FOR INSERT
TO authenticated
WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own conversations"
ON public.chat_conversations
FOR UPDATE
USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

-- Fix RLS policies for chat_messages table
-- Remove public access policy
DROP POLICY IF EXISTS "Anyone can view messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Anyone can create messages" ON public.chat_messages;

-- Add user-scoped policies
CREATE POLICY "Users can view own messages"
ON public.chat_messages
FOR SELECT
USING (
  conversation_id IN (
    SELECT id FROM chat_conversations 
    WHERE user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role)
  )
);

CREATE POLICY "Authenticated users can create messages"
ON public.chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  conversation_id IN (
    SELECT id FROM chat_conversations 
    WHERE user_id = auth.uid()
  )
);

-- Restrict chat_knowledge_base to authenticated users
DROP POLICY IF EXISTS "Anyone can view knowledge base" ON public.chat_knowledge_base;

CREATE POLICY "Authenticated users can view knowledge base"
ON public.chat_knowledge_base
FOR SELECT
TO authenticated
USING (true);

-- Restrict ip_whitelist to authenticated users
DROP POLICY IF EXISTS "Anyone can view enabled IPs" ON public.ip_whitelist;

CREATE POLICY "Authenticated users can view enabled IPs"
ON public.ip_whitelist
FOR SELECT
TO authenticated
USING (enabled = true);