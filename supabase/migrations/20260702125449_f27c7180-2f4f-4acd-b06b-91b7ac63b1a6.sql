CREATE OR REPLACE FUNCTION public.get_widget_allowlisted_domains(_widget_id uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(DISTINCT d), ARRAY[]::text[]) FROM (
    SELECT lower(
             regexp_replace(
               regexp_replace(
                 regexp_replace(coalesce(knowledge_source_website, ''), '^https?://', ''),
                 '/.*$', ''
               ),
               '^www\.', ''
             )
           ) AS d
      FROM public.widget_configurations
      WHERE id = _widget_id AND knowledge_source_website IS NOT NULL
    UNION
    SELECT lower(regexp_replace(regexp_replace(domain, '^https?://', ''), '^www\.', ''))
      FROM public.widget_domain_aliases
      WHERE widget_id = _widget_id
  ) s
  WHERE d IS NOT NULL AND d <> '';
$$;

GRANT EXECUTE ON FUNCTION public.get_widget_allowlisted_domains(uuid) TO authenticated, service_role;