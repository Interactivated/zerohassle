-- Drop the problematic policy that causes infinite recursion
DROP POLICY IF EXISTS "Support agents can view team members" ON public.support_agents;

-- Create a security definer function to check if user is an agent for a widget
-- This avoids infinite recursion by running with definer privileges
CREATE OR REPLACE FUNCTION public.user_is_agent_for_widget_id(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.support_agents
    WHERE user_id = _user_id
      AND widget_id = _widget_id
  )
$$;

-- Create a function to get all widget_ids a user is an agent for
CREATE OR REPLACE FUNCTION public.get_agent_widget_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT widget_id
  FROM public.support_agents
  WHERE user_id = _user_id
$$;

-- Recreate the policy using the security definer function
-- Agents can see other agents in the same widget (team visibility)
CREATE POLICY "Support agents can view team members"
ON public.support_agents
FOR SELECT
USING (
  widget_id IN (SELECT public.get_agent_widget_ids(auth.uid()))
);