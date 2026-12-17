-- Assign orphaned widgets to their proper owners based on domain/widget_title
-- Example Shop widget to support@example-shop.test user
UPDATE widget_configurations 
SET owner_user_id = '00000000-0000-4000-8000-000000000007'
WHERE id = '850312c8-ffee-4e2f-808f-174957f74aba';

-- Assign other null owner widgets to the test user for now (can be reassigned later)
UPDATE widget_configurations 
SET owner_user_id = '5806668a-592d-4e5b-8c52-5dfb89395d89'
WHERE owner_user_id IS NULL AND id != '850312c8-ffee-4e2f-808f-174957f74aba';