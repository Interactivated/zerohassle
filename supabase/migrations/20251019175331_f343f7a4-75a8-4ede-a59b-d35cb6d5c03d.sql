-- Add unique index to prevent duplicate support sessions per conversation
CREATE UNIQUE INDEX IF NOT EXISTS uidx_support_sessions_conversation 
ON public.support_sessions (conversation_id);

-- Ensure realtime is properly configured (idempotent)
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;
ALTER TABLE public.support_sessions REPLICA IDENTITY FULL;