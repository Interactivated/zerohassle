-- Drop the existing unique constraint on drive_file_id alone
ALTER TABLE public.knowledge_documents DROP CONSTRAINT IF EXISTS knowledge_documents_drive_file_id_key;

-- Add a new unique constraint on the combination of drive_file_id and widget_id
-- This allows the same drive file to be synced to multiple widgets separately
ALTER TABLE public.knowledge_documents ADD CONSTRAINT knowledge_documents_drive_file_widget_unique UNIQUE (drive_file_id, widget_id);