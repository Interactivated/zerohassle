-- Fix infinite recursion between widget_configurations and user_widget_assignments RLS policies
-- The issue: widget_configurations policy checks user_widget_assignments, and user_widget_assignments policy checks widget_configurations

-- Step 1: Create a security definer function to check if user owns a widget
-- This breaks the circular reference by using SECURITY DEFINER to bypass RLS
CREATE OR REPLACE FUNCTION public.user_owns_widget(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM widget_configurations
    WHERE id = _widget_id
      AND owner_user_id = _user_id
  )
$$;

-- Step 2: Drop the problematic policy that causes recursion
DROP POLICY IF EXISTS "Widget owners can view assignments" ON user_widget_assignments;

-- Step 3: Create a new policy using the security definer function
CREATE POLICY "Widget owners can view assignments" ON user_widget_assignments
FOR SELECT USING (
  user_owns_widget(auth.uid(), widget_id)
);