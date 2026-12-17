-- Add title column to chat_conversations table
ALTER TABLE public.chat_conversations 
ADD COLUMN title TEXT;