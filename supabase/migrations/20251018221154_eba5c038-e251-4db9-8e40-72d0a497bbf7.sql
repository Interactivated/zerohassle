-- Drop the overly permissive policy that allows unauthenticated access
DROP POLICY IF EXISTS "Anyone can view documents" ON public.knowledge_documents;

-- Create a new policy that restricts access to authenticated users only
CREATE POLICY "Authenticated users can view documents" 
ON public.knowledge_documents 
FOR SELECT 
TO authenticated 
USING (true);