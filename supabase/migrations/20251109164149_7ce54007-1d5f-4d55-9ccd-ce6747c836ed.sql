-- Add support online/offline toggle and support hours to widget_configurations
ALTER TABLE public.widget_configurations 
ADD COLUMN support_online boolean NOT NULL DEFAULT true,
ADD COLUMN support_hours text DEFAULT 'Monday-Friday, 9am-5pm EST';

-- Create support_agents table for managing support team members
CREATE TABLE public.support_agents (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  widget_id uuid NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE(widget_id, user_id)
);

-- Enable RLS on support_agents table
ALTER TABLE public.support_agents ENABLE ROW LEVEL SECURITY;

-- Widget owners can view their support agents
CREATE POLICY "Widget owners can view their support agents"
ON public.support_agents
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);

-- Widget owners can insert support agents (with limit enforced at app level)
CREATE POLICY "Widget owners can insert support agents"
ON public.support_agents
FOR INSERT
TO authenticated
WITH CHECK (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);

-- Widget owners can delete support agents
CREATE POLICY "Widget owners can delete support agents"
ON public.support_agents
FOR DELETE
TO authenticated
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
  OR has_role(auth.uid(), 'admin'::app_role)
);

-- Support agents can view support sessions for their assigned widgets
CREATE POLICY "Support agents can view their widget support sessions"
ON public.support_sessions
FOR SELECT
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.support_agents
    WHERE user_id = auth.uid()
  )
);

-- Support agents can update support sessions for their assigned widgets
CREATE POLICY "Support agents can update their widget support sessions"
ON public.support_sessions
FOR UPDATE
TO authenticated
USING (
  widget_id IN (
    SELECT widget_id FROM public.support_agents
    WHERE user_id = auth.uid()
  )
);

-- Support agents can view messages in their assigned widget conversations
CREATE POLICY "Support agents can view their widget messages"
ON public.chat_messages
FOR SELECT
TO authenticated
USING (
  conversation_id IN (
    SELECT cc.id FROM chat_conversations cc
    INNER JOIN support_agents sa ON cc.widget_id = sa.widget_id
    WHERE sa.user_id = auth.uid()
  )
);

-- Support agents can send messages in their assigned widget conversations
CREATE POLICY "Support agents can send messages in their widget conversations"
ON public.chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
  conversation_id IN (
    SELECT cc.id FROM chat_conversations cc
    INNER JOIN support_agents sa ON cc.widget_id = sa.widget_id
    WHERE sa.user_id = auth.uid()
  )
);

-- Create a function to get agent name from user_id
CREATE OR REPLACE FUNCTION public.get_agent_name(agent_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT name
  FROM public.support_agents
  WHERE user_id = agent_id
  LIMIT 1;
$$;