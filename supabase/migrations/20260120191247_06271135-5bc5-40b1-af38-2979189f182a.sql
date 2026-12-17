-- ============================================
-- RAG OPTIMIZATION: Document Chunks & CSV Embeddings
-- ============================================

-- 1. Create document_chunks table for intelligent chunking
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES public.knowledge_documents(id) ON DELETE CASCADE,
  widget_id UUID NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  content_summary TEXT,
  token_count INTEGER,
  embedding extensions.vector(1536),
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;

-- RLS policies for document_chunks (using owner_user_id and user_widget_assignments)
CREATE POLICY "Widget owners can view document chunks"
  ON public.document_chunks
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.widget_configurations wc
      WHERE wc.id = document_chunks.widget_id
      AND wc.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.user_widget_assignments uwa
      WHERE uwa.widget_id = document_chunks.widget_id
      AND uwa.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'admin'
    )
  );

CREATE POLICY "Widget owners can manage document chunks"
  ON public.document_chunks
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.widget_configurations wc
      WHERE wc.id = document_chunks.widget_id
      AND wc.owner_user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.role = 'admin'
    )
  );

-- 2. Add embedding column to csv_knowledge_data for semantic search
ALTER TABLE public.csv_knowledge_data 
ADD COLUMN IF NOT EXISTS embedding extensions.vector(1536),
ADD COLUMN IF NOT EXISTS content_text TEXT,
ADD COLUMN IF NOT EXISTS relevance_score FLOAT DEFAULT 0;

-- 3. Create indexes for efficient vector search
CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding 
  ON public.document_chunks 
  USING ivfflat (embedding vector_cosine_ops) 
  WITH (lists = 100);

CREATE INDEX IF NOT EXISTS idx_document_chunks_widget_id 
  ON public.document_chunks(widget_id);

CREATE INDEX IF NOT EXISTS idx_document_chunks_document_id 
  ON public.document_chunks(document_id);

CREATE INDEX IF NOT EXISTS idx_csv_knowledge_data_embedding 
  ON public.csv_knowledge_data 
  USING ivfflat (embedding vector_cosine_ops) 
  WITH (lists = 100);

-- 4. Create semantic search function for document chunks
CREATE OR REPLACE FUNCTION match_document_chunks(
  query_embedding extensions.vector(1536),
  match_widget_id uuid,
  match_threshold float DEFAULT 0.3,
  match_count int DEFAULT 10
)
RETURNS TABLE (
  id uuid,
  document_id uuid,
  chunk_index int,
  content text,
  content_summary text,
  file_name text,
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
    dc.id,
    dc.document_id,
    dc.chunk_index,
    dc.content,
    dc.content_summary,
    kd.file_name,
    kd.source_type,
    kd.source_url,
    1 - (dc.embedding <=> query_embedding) AS similarity
  FROM document_chunks dc
  JOIN knowledge_documents kd ON kd.id = dc.document_id
  WHERE dc.widget_id = match_widget_id
    AND dc.embedding IS NOT NULL
    AND 1 - (dc.embedding <=> query_embedding) > match_threshold
  ORDER BY dc.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- 5. Create semantic search function for CSV data
CREATE OR REPLACE FUNCTION match_csv_knowledge(
  query_embedding extensions.vector(1536),
  match_widget_id uuid,
  match_threshold float DEFAULT 0.3,
  match_count int DEFAULT 15
)
RETURNS TABLE (
  id uuid,
  file_name text,
  row_data jsonb,
  content_text text,
  similarity float
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    ck.id,
    ck.file_name,
    ck.row_data,
    ck.content_text,
    1 - (ck.embedding <=> query_embedding) AS similarity
  FROM csv_knowledge_data ck
  WHERE ck.widget_id = match_widget_id
    AND ck.embedding IS NOT NULL
    AND 1 - (ck.embedding <=> query_embedding) > match_threshold
  ORDER BY ck.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- 6. Add widget configuration columns for provider-specific features
ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS openai_assistant_id TEXT,
ADD COLUMN IF NOT EXISTS openai_vector_store_id TEXT,
ADD COLUMN IF NOT EXISTS gemini_cache_id TEXT,
ADD COLUMN IF NOT EXISTS gemini_cache_expires_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS knowledge_sync_status TEXT DEFAULT 'idle',
ADD COLUMN IF NOT EXISTS knowledge_last_synced_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS rag_optimization_enabled BOOLEAN DEFAULT true;

-- 7. Create trigger to update updated_at
CREATE OR REPLACE FUNCTION update_document_chunks_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_document_chunks_updated_at_trigger
  BEFORE UPDATE ON public.document_chunks
  FOR EACH ROW
  EXECUTE FUNCTION update_document_chunks_updated_at();