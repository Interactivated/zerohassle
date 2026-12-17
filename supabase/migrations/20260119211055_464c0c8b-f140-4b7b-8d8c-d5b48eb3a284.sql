-- Create a function to match documents by embedding similarity
-- This uses cosine similarity for semantic search

CREATE OR REPLACE FUNCTION match_knowledge_documents(
  query_embedding extensions.vector(1536),
  match_widget_id uuid,
  match_threshold float DEFAULT 0.5,
  match_count int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  file_name text,
  content text,
  source_type text,
  source_url text,
  similarity float
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    kd.id,
    kd.file_name,
    kd.content,
    kd.source_type,
    kd.source_url,
    1 - (kd.embedding <=> query_embedding) AS similarity
  FROM knowledge_documents kd
  WHERE kd.widget_id = match_widget_id
    AND kd.embedding IS NOT NULL
    AND 1 - (kd.embedding <=> query_embedding) > match_threshold
  ORDER BY kd.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- Grant execute permission to authenticated and anon users (for widget access)
GRANT EXECUTE ON FUNCTION match_knowledge_documents TO authenticated;
GRANT EXECUTE ON FUNCTION match_knowledge_documents TO anon;

-- Create an index to improve embedding search performance if not exists
-- (The index may already exist from earlier migrations)
DROP INDEX IF EXISTS idx_knowledge_documents_embedding;
CREATE INDEX idx_knowledge_documents_embedding 
ON public.knowledge_documents 
USING ivfflat (embedding extensions.vector_cosine_ops) 
WITH (lists = 100);