-- Enable full row replication for real-time reliability
ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;
ALTER TABLE public.support_sessions REPLICA IDENTITY FULL;