-- Add last_requested_at column to support_sessions table to track repeated requests
ALTER TABLE support_sessions 
ADD COLUMN IF NOT EXISTS last_requested_at timestamp with time zone DEFAULT now();

-- Update existing records to use created_at as initial value
UPDATE support_sessions 
SET last_requested_at = created_at 
WHERE last_requested_at IS NULL;