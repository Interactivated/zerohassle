-- Add password_change_required column to support_agents table
ALTER TABLE public.support_agents 
ADD COLUMN IF NOT EXISTS password_change_required boolean DEFAULT false;

-- Update RLS policy to allow agents to update their own password_change_required field
CREATE POLICY "Agents can update their own password_change_required" 
ON public.support_agents 
FOR UPDATE 
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());