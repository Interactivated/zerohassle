-- Add idempotency column for strategist recap emails
ALTER TABLE public.chat_conversations
ADD COLUMN IF NOT EXISTS recap_sent_at TIMESTAMPTZ NULL;