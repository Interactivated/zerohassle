DROP POLICY IF EXISTS "Authenticated users can read widget domain aliases" ON public.widget_domain_aliases;

CREATE POLICY "Owners and admins can read aliases"
ON public.widget_domain_aliases
FOR SELECT
TO authenticated
USING (
  is_widget_owner(auth.uid(), widget_id)
  OR has_role(auth.uid(), 'admin'::app_role)
);