-- Fuzzy / trigram-based fallback search over knowledge_documents,
-- mirroring search_csv_knowledge_fts. Used by ai-chat as a fallback when
-- vector similarity is weak (brand names, single-token industry queries).
CREATE OR REPLACE FUNCTION public.search_knowledge_documents_fts(
  p_widget_id uuid,
  p_query text,
  p_limit integer DEFAULT 30
)
RETURNS TABLE(
  id uuid,
  file_name text,
  content text,
  source_type text,
  source_url text,
  similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_tokens text[];
BEGIN
  SELECT array_agg(DISTINCT t)
  INTO v_tokens
  FROM (
    SELECT lower(unnest(regexp_split_to_array(p_query, E'\\s+'))) AS t
  ) s
  WHERE length(t) >= 3;

  RETURN QUERY
  SELECT
    kd.id,
    kd.file_name,
    kd.content,
    kd.source_type,
    kd.source_url,
    greatest(
      similarity(lower(coalesce(kd.file_name, '')), lower(p_query)),
      similarity(lower(coalesce(kd.content, '')),   lower(p_query)),
      word_similarity(lower(p_query), lower(coalesce(kd.file_name, ''))),
      word_similarity(lower(p_query), lower(coalesce(kd.content, ''))),
      COALESCE((
        SELECT max(greatest(
          word_similarity(tok, lower(coalesce(kd.file_name, ''))),
          word_similarity(tok, lower(coalesce(kd.content, '')))
        ))
        FROM unnest(v_tokens) AS tok
      ), 0)
    )::FLOAT AS similarity
  FROM public.knowledge_documents kd
  WHERE kd.widget_id = p_widget_id
    AND (kd.content IS NOT NULL OR kd.file_name IS NOT NULL)
    AND (
      kd.file_name % p_query
      OR kd.content % p_query
      OR word_similarity(lower(p_query), lower(coalesce(kd.file_name, ''))) > 0.2
      OR word_similarity(lower(p_query), lower(coalesce(kd.content, '')))   > 0.15
      OR (
        v_tokens IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM unnest(v_tokens) AS tok
          WHERE word_similarity(tok, lower(coalesce(kd.file_name, ''))) > 0.6
             OR word_similarity(tok, lower(coalesce(kd.content, '')))   > 0.55
        )
      )
    )
  ORDER BY similarity DESC
  LIMIT p_limit;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.search_knowledge_documents_fts(uuid, text, integer)
  TO authenticated, anon, service_role;

-- Lower the default threshold on match_knowledge_documents from 0.5 -> 0.3
-- (call sites in ai-chat already pass 0.25, but a saner default protects
-- other callers and keeps brand/industry queries surfacing matches.)
CREATE OR REPLACE FUNCTION public.match_knowledge_documents(
  query_embedding extensions.vector,
  match_widget_id uuid,
  match_threshold double precision DEFAULT 0.3,
  match_count integer DEFAULT 10
)
RETURNS TABLE(
  id uuid,
  file_name text,
  content text,
  source_type text,
  source_url text,
  similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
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