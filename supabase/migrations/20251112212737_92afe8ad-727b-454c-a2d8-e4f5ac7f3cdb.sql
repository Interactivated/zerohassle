-- Add read tracking for messages
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS read_by_agent BOOLEAN DEFAULT false;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMP WITH TIME ZONE;

-- Enable realtime for read receipts
ALTER TABLE chat_messages REPLICA IDENTITY FULL;

-- Create index for efficient querying of unread messages
CREATE INDEX IF NOT EXISTS idx_chat_messages_read_by_agent ON chat_messages(conversation_id, read_by_agent) WHERE read_by_agent = false;