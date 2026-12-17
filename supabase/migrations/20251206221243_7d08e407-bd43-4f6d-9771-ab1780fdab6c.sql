-- Add visitor_session_id column to support_tickets table
ALTER TABLE public.support_tickets 
ADD COLUMN visitor_session_id TEXT;

-- Create index for faster lookups
CREATE INDEX idx_support_tickets_visitor_session 
ON public.support_tickets(visitor_session_id);