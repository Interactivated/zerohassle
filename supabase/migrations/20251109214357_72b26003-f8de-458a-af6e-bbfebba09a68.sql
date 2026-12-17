-- Ensure realtime is enabled for support_sessions table
ALTER TABLE support_sessions REPLICA IDENTITY FULL;

-- Add support_sessions to realtime publication if not already there
DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND tablename = 'support_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE support_sessions;
  END IF;
END $$;