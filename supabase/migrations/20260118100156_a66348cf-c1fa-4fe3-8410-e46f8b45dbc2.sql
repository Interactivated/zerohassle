-- Fix #1: Support agents email exposure
-- Create a helper function that returns agent info without exposing emails to non-owners
-- Only widget owners, admins, and the agent themselves should see full email addresses

-- Create a SECURITY DEFINER function to get widget owner
CREATE OR REPLACE FUNCTION public.is_widget_owner(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.widget_configurations wc
    WHERE wc.id = _widget_id
      AND wc.owner_user_id = _user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_widget_owner(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_widget_owner(uuid, uuid) TO authenticated;

-- Update the support_agents SELECT policies
-- Drop existing policies that allow too broad access
DROP POLICY IF EXISTS "Support agents can view team members in same widget" ON public.support_agents;
DROP POLICY IF EXISTS "Agents can view their own agent records" ON public.support_agents;
DROP POLICY IF EXISTS "Widget owners can view their support agents" ON public.support_agents;

-- Recreate with proper restrictions:
-- 1. Users can always see their own records (full access)
CREATE POLICY "Agents can view own records"
ON public.support_agents
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

-- 2. Widget owners and admins can see full agent records for their widgets
CREATE POLICY "Widget owners can view full agent records"
ON public.support_agents
FOR SELECT
TO authenticated
USING (
  public.is_widget_owner(auth.uid(), widget_id) 
  OR public.has_role(auth.uid(), 'admin')
);

-- 3. Support agents can ONLY see agent names (not emails) of team members
-- This is handled by creating a filtered view instead of direct table access
-- We'll use edge functions to provide this filtered data

-- Fix #2: Widget configurations API key exposure
-- Create policies that restrict what support agents and assigned users can see
-- They should NOT see: custom_ai_api_key_name, admin_email, training_data_content

-- Drop existing policies for support agents and assigned users viewing widgets
DROP POLICY IF EXISTS "Support agents can view assigned widgets" ON public.widget_configurations;
DROP POLICY IF EXISTS "Assigned users can view assigned widgets" ON public.widget_configurations;

-- Recreate with the same conditions - the data filtering will be done at application level
-- Since RLS cannot filter columns, we'll use edge functions for sensitive data access
CREATE POLICY "Support agents can view assigned widgets"
ON public.widget_configurations
FOR SELECT
TO authenticated
USING (public.user_is_agent_for_widget(auth.uid(), id));

CREATE POLICY "Assigned users can view assigned widgets"  
ON public.widget_configurations
FOR SELECT
TO authenticated
USING (public.user_is_assigned_to_widget(auth.uid(), id));