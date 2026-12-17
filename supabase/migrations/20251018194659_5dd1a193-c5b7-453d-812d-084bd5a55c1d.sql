-- Add owner_user_id to widget_configurations to support client access
ALTER TABLE public.widget_configurations
ADD COLUMN owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Update RLS policies to allow clients to manage their own widgets
DROP POLICY IF EXISTS "Authenticated users can update configurations" ON public.widget_configurations;
DROP POLICY IF EXISTS "Authenticated users can delete configurations" ON public.widget_configurations;

-- Allow admins to manage all widgets, clients to manage only their own
CREATE POLICY "Users can update their own or all if admin"
ON public.widget_configurations
FOR UPDATE
TO authenticated
USING (
  owner_user_id = auth.uid() 
  OR owner_user_id IS NULL
  OR has_role(auth.uid(), 'admin')
);

CREATE POLICY "Users can delete their own or all if admin"
ON public.widget_configurations
FOR DELETE
TO authenticated
USING (
  owner_user_id = auth.uid()
  OR owner_user_id IS NULL
  OR has_role(auth.uid(), 'admin')
);

-- Update select policy to show users only their widgets (admins see all)
DROP POLICY IF EXISTS "Anyone can view widget configurations" ON public.widget_configurations;

CREATE POLICY "Users can view their own widgets or all if admin"
ON public.widget_configurations
FOR SELECT
TO authenticated
USING (
  owner_user_id = auth.uid()
  OR owner_user_id IS NULL
  OR has_role(auth.uid(), 'admin')
);

CREATE POLICY "Public can view enabled widgets by domain"
ON public.widget_configurations
FOR SELECT
TO anon
USING (enabled = true);