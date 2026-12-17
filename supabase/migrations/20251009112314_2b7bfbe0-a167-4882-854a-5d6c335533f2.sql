-- Add source_domain column to chat_conversations for tracking which websites use the widget
ALTER TABLE public.chat_conversations
ADD COLUMN source_domain TEXT;

-- Add index for better query performance
CREATE INDEX idx_chat_conversations_source_domain ON public.chat_conversations(source_domain);

-- Add a comment explaining the column
COMMENT ON COLUMN public.chat_conversations.source_domain IS 'The domain/hostname where the chat widget was embedded (e.g., example.com)';