
-- Fix match_csv_knowledge to include extensions schema for vector operators
CREATE OR REPLACE FUNCTION public.match_csv_knowledge(query_embedding extensions.vector, match_widget_id uuid, match_threshold double precision DEFAULT 0.3, match_count integer DEFAULT 15)
 RETURNS TABLE(id uuid, file_name text, row_data jsonb, content_text text, similarity double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public, extensions'
AS $function$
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
$function$;

-- Fix match_knowledge_documents too
CREATE OR REPLACE FUNCTION public.match_knowledge_documents(query_embedding extensions.vector, match_widget_id uuid, match_threshold double precision DEFAULT 0.5, match_count integer DEFAULT 10)
 RETURNS TABLE(id uuid, file_name text, content text, source_type text, source_url text, similarity double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public, extensions'
AS $function$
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
$function$;

-- Fix match_document_chunks too
CREATE OR REPLACE FUNCTION public.match_document_chunks(query_embedding extensions.vector, match_widget_id uuid, match_threshold double precision DEFAULT 0.3, match_count integer DEFAULT 10)
 RETURNS TABLE(id uuid, document_id uuid, chunk_index integer, content text, content_summary text, file_name text, source_type text, source_url text, similarity double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public, extensions'
AS $function$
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
$function$;
