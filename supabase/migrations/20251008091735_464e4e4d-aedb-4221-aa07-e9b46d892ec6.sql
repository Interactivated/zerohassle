-- Drop the authenticated-only policies
DROP POLICY IF EXISTS "Users can create their own conversations" ON public.chat_conversations;
DROP POLICY IF EXISTS "Users can view their own conversations" ON public.chat_conversations;
DROP POLICY IF EXISTS "Users can create messages in their conversations" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can view messages in their conversations" ON public.chat_messages;

-- Create public access policies for chat_conversations
CREATE POLICY "Anyone can create conversations"
ON public.chat_conversations
FOR INSERT
TO public
WITH CHECK (true);

CREATE POLICY "Anyone can view conversations"
ON public.chat_conversations
FOR SELECT
TO public
USING (true);

-- Create public access policies for chat_messages
CREATE POLICY "Anyone can create messages"
ON public.chat_messages
FOR INSERT
TO public
WITH CHECK (true);

CREATE POLICY "Anyone can view messages"
ON public.chat_messages
FOR SELECT
TO public
USING (true);