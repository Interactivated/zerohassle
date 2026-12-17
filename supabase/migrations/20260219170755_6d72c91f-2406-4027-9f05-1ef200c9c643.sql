
-- Enable pg_trgm extension for fuzzy text search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN trigram index on csv_knowledge_data content_text for fast ILIKE/similarity searches
CREATE INDEX IF NOT EXISTS csv_knowledge_content_trgm_idx 
  ON public.csv_knowledge_data 
  USING GIN (content_text gin_trgm_ops);

-- GIN trigram index on knowledge_documents content for fast ILIKE searches  
CREATE INDEX IF NOT EXISTS knowledge_docs_content_trgm_idx 
  ON public.knowledge_documents 
  USING GIN (content gin_trgm_ops);

-- Full-text search function for CSV knowledge using trigram similarity
-- This is a third retrieval path alongside vector search and exact ILIKE keyword search.
-- It handles: Example Brand slash tokens, fuzzy artist names, mixed case, partial matches.
CREATE OR REPLACE FUNCTION public.search_csv_knowledge_fts(
  p_widget_id UUID,
  p_query TEXT,
  p_limit INT DEFAULT 60
)
RETURNS TABLE(
  id UUID,
  file_name TEXT,
  content_text TEXT,
  row_data JSONB,
  similarity FLOAT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
  RETURN QUERY
  SELECT
    ck.id,
    ck.file_name,
    ck.content_text,
    ck.row_data,
    -- Use word_similarity for better partial-match handling (e.g. "zappa" in "frank zappa")
    greatest(
      similarity(lower(ck.content_text), lower(p_query)),
      word_similarity(lower(p_query), lower(ck.content_text))
    )::FLOAT AS similarity
  FROM public.csv_knowledge_data ck
  WHERE ck.widget_id = p_widget_id
    AND ck.content_text IS NOT NULL
    AND (
      -- Trigram similarity match (handles fuzzy, partial, slash-delimited)
      ck.content_text % p_query
      OR
      -- Also catch cases where similarity is above a lower threshold via word_similarity
      word_similarity(lower(p_query), lower(ck.content_text)) > 0.15
    )
  ORDER BY similarity DESC
  LIMIT p_limit;
END;
$$;
