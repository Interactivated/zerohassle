-- Drop the overly permissive policy that allows assigned users to view ALL support agents for a widget
-- This exposed agent emails/names/avatars to too many users
DROP POLICY IF EXISTS "Assigned users can view support agents" ON public.support_agents;

-- Also drop the policies that allow assigned users to manage agents
-- (they should not be able to create/delete agents - only widget owners can do that)
DROP POLICY IF EXISTS "Assigned users can delete support agents" ON public.support_agents;
DROP POLICY IF EXISTS "Assigned users can insert support agents" ON public.support_agents;

-- Create a new restricted policy: agents can only see OTHER agents in the same widget
-- if they themselves are agents for that widget (team visibility for collaboration)
CREATE POLICY "Support agents can view team members"
ON public.support_agents
FOR SELECT
USING (
  -- Allow if current user is an agent for the same widget (to see team members)
  widget_id IN (
    SELECT sa.widget_id 
    FROM support_agents sa 
    WHERE sa.user_id = auth.uid()
  )
);