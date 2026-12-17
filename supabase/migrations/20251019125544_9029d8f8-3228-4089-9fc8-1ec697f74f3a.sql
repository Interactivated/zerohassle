-- Fix RLS policies to properly jail users to their own widgets
-- Only admins should see all widgets, including those with null owner_user_id

-- Drop existing policies
DROP POLICY IF EXISTS "Users can view their own widgets or all if admin" ON widget_configurations;
DROP POLICY IF EXISTS "Users can update their own or all if admin" ON widget_configurations;
DROP POLICY IF EXISTS "Users can delete their own or all if admin" ON widget_configurations;
DROP POLICY IF EXISTS "Users can insert their own widgets" ON widget_configurations;

-- Create new policies with proper isolation
CREATE POLICY "Users can view their own widgets"
ON widget_configurations
FOR SELECT
USING (
  (owner_user_id = auth.uid()) OR 
  has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can update their own widgets"
ON widget_configurations
FOR UPDATE
USING (
  (owner_user_id = auth.uid()) OR 
  has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can delete their own widgets"
ON widget_configurations
FOR DELETE
USING (
  (owner_user_id = auth.uid()) OR 
  has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Users can insert their own widgets"
ON widget_configurations
FOR INSERT
WITH CHECK (
  (owner_user_id = auth.uid()) OR 
  has_role(auth.uid(), 'admin'::app_role)
);