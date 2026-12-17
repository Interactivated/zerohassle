
DROP POLICY IF EXISTS "Public read for widget resolution" ON public.widget_domain_aliases;

CREATE POLICY "Authenticated users can read widget domain aliases"
ON public.widget_domain_aliases
FOR SELECT
TO authenticated
USING (true);
