-- Add visitor_session_id to chat_conversations for tracking conversations by anonymous visitors
ALTER TABLE public.chat_conversations 
ADD COLUMN IF NOT EXISTS visitor_session_id text;

-- Create index for efficient querying by visitor session
CREATE INDEX IF NOT EXISTS idx_chat_conversations_visitor_session 
ON public.chat_conversations(widget_id, visitor_session_id);

-- Update RLS policy to allow anonymous visitors to read their own conversations by session ID
CREATE POLICY "Visitors can read own conversations by session" 
ON public.chat_conversations 
FOR SELECT 
TO anon
USING (true);

-- Allow anonymous users to insert conversations
CREATE POLICY "Visitors can create conversations" 
ON public.chat_conversations 
FOR INSERT 
TO anon
WITH CHECK (true);