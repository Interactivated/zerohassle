-- First, create helper functions that bypass RLS using SECURITY DEFINER

-- Function to check if a user owns a specific widget
CREATE OR REPLACE FUNCTION public.user_owns_widget(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.widget_configurations
    WHERE id = _widget_id
      AND owner_user_id = _user_id
  )
$$;

GRANT EXECUTE ON FUNCTION public.user_owns_widget(uuid, uuid) TO authenticated;

-- Function to check if a user is a support agent for a specific widget
CREATE OR REPLACE FUNCTION public.user_is_agent_for_widget(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.support_agents
    WHERE user_id = _user_id
      AND widget_id = _widget_id
  )
$$;

GRANT EXECUTE ON FUNCTION public.user_is_agent_for_widget(uuid, uuid) TO authenticated;

-- Function to get all widget IDs owned by a user
CREATE OR REPLACE FUNCTION public.get_user_widget_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT id FROM public.widget_configurations WHERE owner_user_id = _user_id
$$;

GRANT EXECUTE ON FUNCTION public.get_user_widget_ids(uuid) TO authenticated;

-- Function to get all widget IDs where user is a support agent
CREATE OR REPLACE FUNCTION public.get_agent_widget_ids(_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT widget_id FROM public.support_agents WHERE user_id = _user_id
$$;

GRANT EXECUTE ON FUNCTION public.get_agent_widget_ids(uuid) TO authenticated;

-- Now drop the problematic policies and recreate them using the helper functions

-- Drop problematic support_agents policies
DROP POLICY IF EXISTS "Widget owners can view their support agents" ON public.support_agents;
DROP POLICY IF EXISTS "Widget owners can insert support agents" ON public.support_agents;
DROP POLICY IF EXISTS "Widget owners can delete support agents" ON public.support_agents;

-- Drop problematic widget_configurations policy
DROP POLICY IF EXISTS "Support agents can view assigned widgets" ON public.widget_configurations;

-- Recreate support_agents policies using helper functions
CREATE POLICY "Widget owners can view their support agents" 
ON public.support_agents 
FOR SELECT 
TO authenticated
USING (
  user_owns_widget(auth.uid(), widget_id) 
  OR has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Widget owners can insert support agents" 
ON public.support_agents 
FOR INSERT 
TO authenticated
WITH CHECK (
  user_owns_widget(auth.uid(), widget_id) 
  OR has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Widget owners can delete support agents" 
ON public.support_agents 
FOR DELETE 
TO authenticated
USING (
  user_owns_widget(auth.uid(), widget_id) 
  OR has_role(auth.uid(), 'admin'::app_role)
);

-- Recreate widget_configurations policy for support agents using helper function
CREATE POLICY "Support agents can view assigned widgets" 
ON public.widget_configurations 
FOR SELECT 
TO authenticated
USING (
  user_is_agent_for_widget(auth.uid(), id)
);