-- Add attachment columns to ticket_messages table
ALTER TABLE public.ticket_messages
ADD COLUMN attachment_url TEXT,
ADD COLUMN attachment_name TEXT,
ADD COLUMN attachment_type TEXT,
ADD COLUMN attachment_size INTEGER;