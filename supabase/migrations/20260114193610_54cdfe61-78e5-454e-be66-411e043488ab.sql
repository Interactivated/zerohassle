-- Fix knowledge_documents RLS policy to restrict viewing to widget owners, assigned users, and admins

-- Drop the overly permissive policy
DROP POLICY IF EXISTS "Authenticated users can view documents" ON public.knowledge_documents;

-- Create proper restrictive SELECT policies

-- Widget owners can view their widget's documents
CREATE POLICY "Widget owners can view their widget documents"
ON public.knowledge_documents
FOR SELECT
USING (
  widget_id IN (
    SELECT id FROM widget_configurations 
    WHERE owner_user_id = auth.uid()
  )
);

-- Assigned users can view their widget's documents
CREATE POLICY "Assigned users can view their widget documents"
ON public.knowledge_documents
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM user_widget_assignments 
    WHERE user_id = auth.uid()
  )
);

-- Support agents can view their widget's documents
CREATE POLICY "Support agents can view their widget documents"
ON public.knowledge_documents
FOR SELECT
USING (
  widget_id IN (
    SELECT widget_id FROM support_agents 
    WHERE user_id = auth.uid()
  )
);

-- Admins can view all documents
CREATE POLICY "Admins can view all documents"
ON public.knowledge_documents
FOR SELECT
USING (has_role(auth.uid(), 'admin'::app_role));