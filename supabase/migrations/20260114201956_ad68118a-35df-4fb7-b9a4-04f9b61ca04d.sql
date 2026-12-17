-- Add assigned_agent_id column to support_tickets table
ALTER TABLE public.support_tickets 
ADD COLUMN assigned_agent_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Add assigned_agent_name column for display purposes (denormalized for efficiency)
ALTER TABLE public.support_tickets 
ADD COLUMN assigned_agent_name text;

-- Add assigned_at timestamp
ALTER TABLE public.support_tickets 
ADD COLUMN assigned_at timestamp with time zone;