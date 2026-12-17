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
  v_qlower text;
BEGIN
  v_qlower := lower(p_query);

  SELECT array_agg(DISTINCT t)
  INTO v_tokens
  FROM (
    SELECT lower(unnest(regexp_split_to_array(p_query, E'\\s+'))) AS t
  ) s
  WHERE length(t) >= 3
    -- Drop generic tokens that match every doc and cause score ties
    AND t NOT IN (
      'the','and','for','with','from','show','tell','about','your','our',
      'what','which','have','has','any','can','you','case','cases','study','studies',
      'work','works','industry','industries','project','projects','example','examples',
      'built','build','made','developed','please','give','more','this','that','those','some'
    );

  RETURN QUERY
  WITH scored AS (
    SELECT
      kd.id,
      kd.file_name,
      kd.content,
      kd.source_type,
      kd.source_url,
      -- File-name (title) similarity dominates — titles uniquely identify case studies.
      greatest(
        similarity(lower(coalesce(kd.file_name, '')), v_qlower),
        word_similarity(v_qlower, lower(coalesce(kd.file_name, ''))),
        COALESCE((
          SELECT max(word_similarity(tok, lower(coalesce(kd.file_name, ''))))
          FROM unnest(v_tokens) AS tok
        ), 0)
      ) AS title_sim,
      -- Content similarity demoted — used only as a tiebreaker / fallback.
      greatest(
        similarity(lower(coalesce(kd.content, '')), v_qlower),
        word_similarity(v_qlower, lower(coalesce(kd.content, '')))
      ) AS content_sim
    FROM public.knowledge_documents kd
    WHERE kd.widget_id = p_widget_id
      AND (kd.content IS NOT NULL OR kd.file_name IS NOT NULL)
      AND (
        kd.file_name % p_query
        OR kd.content % p_query
        OR word_similarity(v_qlower, lower(coalesce(kd.file_name, ''))) > 0.2
        OR (
          v_tokens IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM unnest(v_tokens) AS tok
            WHERE word_similarity(tok, lower(coalesce(kd.file_name, ''))) > 0.5
               OR word_similarity(tok, lower(coalesce(kd.content, '')))   > 0.7
          )
        )
      )
  )
  SELECT
    s.id,
    s.file_name,
    s.content,
    s.source_type,
    s.source_url,
    -- 75% title, 25% content. Title-only hits (Trovier) easily beat
    -- generic content matches; both-hit rows (real estate + Trovier title)
    -- still rank top.
    (s.title_sim * 0.75 + s.content_sim * 0.25)::FLOAT AS similarity
  FROM scored s
  ORDER BY (s.title_sim * 0.75 + s.content_sim * 0.25) DESC, s.title_sim DESC
  LIMIT p_limit;
END;
$function$;