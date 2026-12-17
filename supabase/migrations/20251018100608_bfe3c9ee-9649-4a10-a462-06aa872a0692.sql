-- Add human support request tracking to chat_conversations
ALTER TABLE public.chat_conversations 
ADD COLUMN human_requested boolean NOT NULL DEFAULT false,
ADD COLUMN human_requested_at timestamp with time zone;