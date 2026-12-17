-- Remove the overly permissive public SELECT policy on widget_configurations
-- This policy was allowing anyone to see all enabled widgets
DROP POLICY IF EXISTS "Public can view enabled widgets by domain" ON public.widget_configurations;

-- The correct access control is already in place via:
-- "Users can view their own widgets or all if admin" policy
-- This ensures users only see widgets they own, unowned widgets, or all if admin

-- Update the widget_configurations table to ensure owner_user_id is set for the Example Owner widget
-- This ensures proper ownership is established
UPDATE public.widget_configurations
SET owner_user_id = (
  SELECT id FROM auth.users WHERE email = 'owner@example.com'
)
WHERE widget_title = 'Example Owner Rugs AI Assistant'
  AND owner_user_id IS NULL;