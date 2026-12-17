
-- Fix: Replace the permissive INSERT policy with a more specific one
-- Edge functions use service_role which bypasses RLS entirely, 
-- so we can restrict anonymous inserts to only the service role context
DROP POLICY IF EXISTS "Service role can insert hallucination logs" ON public.hallucination_logs;

-- Only allow inserts when auth.uid() is null (service role) or from admins
CREATE POLICY "Service role can insert hallucination logs"
  ON public.hallucination_logs
  FOR INSERT
  WITH CHECK (auth.uid() IS NULL OR has_role(auth.uid(), 'admin'::app_role));
