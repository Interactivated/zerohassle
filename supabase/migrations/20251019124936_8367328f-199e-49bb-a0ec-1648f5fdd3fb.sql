-- Create the support@example-shop.test user and assign widget
-- Note: We'll create the user via edge function, this migration just handles the widget assignment
-- after the user is created

-- First, let's add a comment about the manual step needed
COMMENT ON TABLE widget_configurations IS 'After creating user via admin-create-user function, update widget owner_user_id';
