-- Add notes field to support_sessions table
ALTER TABLE support_sessions
ADD COLUMN IF NOT EXISTS agent_notes TEXT;

-- Add updated_by field to track who last updated the notes
ALTER TABLE support_sessions
ADD COLUMN IF NOT EXISTS notes_updated_by UUID REFERENCES auth.users(id);

-- Add notes_updated_at timestamp
ALTER TABLE support_sessions
ADD COLUMN IF NOT EXISTS notes_updated_at TIMESTAMP WITH TIME ZONE;