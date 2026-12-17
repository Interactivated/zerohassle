-- Enable pg_trgm extension for fast ILIKE searches
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN trigram index on knowledge_documents.content for fast ILIKE
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_content_trgm 
ON public.knowledge_documents USING gin (content gin_trgm_ops);

-- GIN trigram index on knowledge_documents.file_name for fast ILIKE
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_filename_trgm 
ON public.knowledge_documents USING gin (file_name gin_trgm_ops);

-- GIN trigram index on csv_knowledge_data.content_text for fast ILIKE
CREATE INDEX IF NOT EXISTS idx_csv_knowledge_content_trgm 
ON public.csv_knowledge_data USING gin (content_text gin_trgm_ops);

-- Composite index for widget_id + is_published filtering on knowledge_documents
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_widget_published 
ON public.knowledge_documents (widget_id, is_published) WHERE is_published = true;