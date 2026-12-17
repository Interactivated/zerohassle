-- Drop existing policies
DROP POLICY IF EXISTS "Users can view their own widgets or all if admin" ON public.widget_configurations;
DROP POLICY IF EXISTS "Users can update their own or all if admin" ON public.widget_configurations;
DROP POLICY IF EXISTS "Users can delete their own or all if admin" ON public.widget_configurations;
DROP POLICY IF EXISTS "Authenticated users can insert configurations" ON public.widget_configurations;

-- Create new policies without the owner_user_id IS NULL allowance
CREATE POLICY "Users can view their own widgets or all if admin"
ON public.widget_configurations
FOR SELECT
TO authenticated
USING (
  owner_user_id = auth.uid() 
  OR has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can update their own or all if admin"
ON public.widget_configurations
FOR UPDATE
TO authenticated
USING (
  owner_user_id = auth.uid() 
  OR has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can delete their own or all if admin"
ON public.widget_configurations
FOR DELETE
TO authenticated
USING (
  owner_user_id = auth.uid() 
  OR has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Admins can insert configurations"
ON public.widget_configurations
FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'admin'::app_role)
);