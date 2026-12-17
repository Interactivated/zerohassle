-- Drop the existing restrictive INSERT policy
DROP POLICY IF EXISTS "Admins can insert configurations" ON widget_configurations;

-- Create a new policy that allows users to insert their own widgets
CREATE POLICY "Users can insert their own widgets"
ON widget_configurations
FOR INSERT
WITH CHECK (owner_user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));