-- Ensure support_sessions has realtime enabled
ALTER TABLE public.support_sessions REPLICA IDENTITY FULL;

-- Add support_sessions to the supabase_realtime publication if not already added
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND schemaname = 'public' 
    AND tablename = 'support_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.support_sessions;
  END IF;
END $$;

-- Also ensure chat_messages has realtime enabled (should already be but let's be safe)
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND schemaname = 'public' 
    AND tablename = 'chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;
END $$;