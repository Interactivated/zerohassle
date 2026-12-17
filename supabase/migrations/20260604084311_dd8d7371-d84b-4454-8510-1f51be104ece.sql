
-- =====================================================================
-- ROLLBACK REFERENCE — previous body of search_csv_knowledge_fts:
--
-- RETURN QUERY
-- SELECT ck.id, ck.file_name, ck.content_text, ck.row_data,
--   greatest(
--     similarity(lower(ck.content_text), lower(p_query)),
--     word_similarity(lower(p_query), lower(ck.content_text))
--   )::FLOAT AS similarity
-- FROM public.csv_knowledge_data ck
-- WHERE ck.widget_id = p_widget_id
--   AND ck.content_text IS NOT NULL
--   AND (
--     ck.content_text % p_query
--     OR word_similarity(lower(p_query), lower(ck.content_text)) > 0.15
--   )
-- ORDER BY similarity DESC
-- LIMIT p_limit;
-- =====================================================================

CREATE OR REPLACE FUNCTION public.search_csv_knowledge_fts(
  p_widget_id uuid,
  p_query text,
  p_limit integer DEFAULT 80
)
RETURNS TABLE(
  id uuid,
  file_name text,
  content_text text,
  row_data jsonb,
  similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_tokens text[];
BEGIN
  -- Extract per-token list for fuzzy expansion (length >= 4, lowercased).
  -- This lets a single misspelled word ("floyed") still match its neighbour
  -- ("floyd") even when the whole-query trigram threshold is missed.
  SELECT array_agg(DISTINCT t)
  INTO v_tokens
  FROM (
    SELECT lower(unnest(regexp_split_to_array(p_query, E'\\s+'))) AS t
  ) s
  WHERE length(t) >= 4;

  RETURN QUERY
  SELECT
    ck.id,
    ck.file_name,
    ck.content_text,
    ck.row_data,
    greatest(
      similarity(lower(ck.content_text), lower(p_query)),
      word_similarity(lower(p_query), lower(ck.content_text)),
      COALESCE((
        SELECT max(word_similarity(tok, lower(ck.content_text)))
        FROM unnest(v_tokens) AS tok
      ), 0)
    )::FLOAT AS similarity
  FROM public.csv_knowledge_data ck
  WHERE ck.widget_id = p_widget_id
    AND ck.content_text IS NOT NULL
    AND (
      -- whole-query trigram operator
      ck.content_text % p_query
      -- whole-query word_similarity fallback
      OR word_similarity(lower(p_query), lower(ck.content_text)) > 0.15
      -- per-token fuzzy expansion (typo tolerance)
      OR (
        v_tokens IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM unnest(v_tokens) AS tok
          WHERE word_similarity(tok, lower(ck.content_text)) > 0.55
        )
      )
    )
  ORDER BY similarity DESC
  LIMIT p_limit;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.search_csv_knowledge_fts(uuid, text, integer) TO authenticated, service_role;


-- =====================================================================
-- New: suggest the closest catalog token for a user-typed token.
-- Used by ai-chat as a query-normalisation preprocessor so misspelled
-- artist/product names are auto-corrected before phrase ILIKE search runs.
-- Returns the empty string when no good correction is found.
-- =====================================================================
CREATE OR REPLACE FUNCTION public.suggest_csv_token_correction(
  p_widget_id uuid,
  p_token text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_token text;
  v_best text;
  v_sim  double precision;
BEGIN
  v_token := lower(trim(p_token));
  IF v_token IS NULL OR length(v_token) < 4 THEN
    RETURN '';
  END IF;

  -- Pull a small candidate set of rows containing tokens trigram-similar
  -- to the input, then unnest & rank words. We cap row scan via the
  -- existing trigram GIN index on content_text.
  WITH candidates AS (
    SELECT lower(ck.content_text) AS txt
    FROM public.csv_knowledge_data ck
    WHERE ck.widget_id = p_widget_id
      AND ck.content_text IS NOT NULL
      AND ck.content_text % v_token
    LIMIT 200
  ),
  words AS (
    SELECT DISTINCT w
    FROM candidates,
         LATERAL regexp_split_to_table(txt, E'[^a-z0-9]+') AS w
    WHERE length(w) >= 3
  )
  SELECT w, similarity(w, v_token) AS s
  INTO v_best, v_sim
  FROM words
  WHERE w <> v_token
  ORDER BY s DESC
  LIMIT 1;

  IF v_best IS NULL OR v_sim < 0.7 THEN
    RETURN '';
  END IF;

  RETURN v_best;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.suggest_csv_token_correction(uuid, text) TO authenticated, service_role;
