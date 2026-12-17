-- Add custom AI model configuration fields to widget_configurations
ALTER TABLE widget_configurations
ADD COLUMN IF NOT EXISTS custom_ai_provider TEXT,
ADD COLUMN IF NOT EXISTS custom_ai_model TEXT,
ADD COLUMN IF NOT EXISTS custom_ai_api_key_name TEXT,
ADD COLUMN IF NOT EXISTS use_custom_ai BOOLEAN DEFAULT false;

-- Add CSV knowledge base storage
CREATE TABLE IF NOT EXISTS csv_knowledge_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  widget_id UUID REFERENCES widget_configurations(id) ON DELETE CASCADE NOT NULL,
  file_name TEXT NOT NULL,
  row_data JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS on csv_knowledge_data
ALTER TABLE csv_knowledge_data ENABLE ROW LEVEL SECURITY;

-- Authenticated users can view their own CSV data
CREATE POLICY "Users can view their own CSV data"
ON csv_knowledge_data
FOR SELECT
USING (
  widget_id IN (
    SELECT id FROM widget_configurations 
    WHERE owner_user_id = auth.uid() OR owner_user_id IS NULL OR has_role(auth.uid(), 'admin'::app_role)
  )
);

-- Authenticated users can insert CSV data
CREATE POLICY "Users can insert CSV data"
ON csv_knowledge_data
FOR INSERT
WITH CHECK (
  widget_id IN (
    SELECT id FROM widget_configurations 
    WHERE owner_user_id = auth.uid() OR owner_user_id IS NULL OR has_role(auth.uid(), 'admin'::app_role)
  )
);

-- Authenticated users can delete their own CSV data
CREATE POLICY "Users can delete their own CSV data"
ON csv_knowledge_data
FOR DELETE
USING (
  widget_id IN (
    SELECT id FROM widget_configurations 
    WHERE owner_user_id = auth.uid() OR owner_user_id IS NULL OR has_role(auth.uid(), 'admin'::app_role)
  )
);

-- Add index for faster queries
CREATE INDEX IF NOT EXISTS idx_csv_knowledge_widget_id ON csv_knowledge_data(widget_id);

-- Create trigger for updated_at
CREATE OR REPLACE FUNCTION update_csv_knowledge_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_csv_knowledge_updated_at_trigger
BEFORE UPDATE ON csv_knowledge_data
FOR EACH ROW
EXECUTE FUNCTION update_csv_knowledge_updated_at();