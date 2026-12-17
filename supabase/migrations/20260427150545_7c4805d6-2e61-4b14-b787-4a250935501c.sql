
-- Restrict access to widget_configurations.custom_ai_api_key column
-- so support agents and assigned team members cannot read owner secrets.
-- Edge functions use the service_role and remain unaffected.

REVOKE SELECT (custom_ai_api_key) ON public.widget_configurations FROM PUBLIC;
REVOKE SELECT (custom_ai_api_key) ON public.widget_configurations FROM anon;
REVOKE SELECT (custom_ai_api_key) ON public.widget_configurations FROM authenticated;

-- Only the owner needs UPDATE on the secret column from the client (admins via service role).
REVOKE UPDATE (custom_ai_api_key) ON public.widget_configurations FROM PUBLIC;
REVOKE UPDATE (custom_ai_api_key) ON public.widget_configurations FROM anon;
GRANT  UPDATE (custom_ai_api_key) ON public.widget_configurations TO authenticated;
-- (Row-level update policy still restricts UPDATE to owner/admin.)

-- Helper: lets the owner UI know whether a key is configured, without exposing the value.
CREATE OR REPLACE FUNCTION public.widget_has_custom_ai_api_key(_widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.widget_configurations wc
    WHERE wc.id = _widget_id
      AND (wc.owner_user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::app_role))
      AND wc.custom_ai_api_key IS NOT NULL
      AND length(btrim(wc.custom_ai_api_key)) > 0
  );
$$;

REVOKE EXECUTE ON FUNCTION public.widget_has_custom_ai_api_key(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.widget_has_custom_ai_api_key(uuid) TO authenticated;
