
-- Make the chat-attachments bucket private
UPDATE storage.buckets SET public = false WHERE id = 'chat-attachments';

-- Remove the policy that exposed all files publicly
DROP POLICY IF EXISTS "Anyone can view chat attachments" ON storage.objects;
