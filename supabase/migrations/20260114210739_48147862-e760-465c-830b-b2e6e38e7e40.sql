-- Add avatar_url column to support_agents table
ALTER TABLE public.support_agents 
ADD COLUMN avatar_url text;