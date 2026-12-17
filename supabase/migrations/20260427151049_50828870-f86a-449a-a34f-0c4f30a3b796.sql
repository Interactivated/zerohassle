
DROP POLICY IF EXISTS "Service role can insert email logs" ON public.email_delivery_logs;

-- service_role bypasses RLS by default, so no replacement INSERT policy is
-- needed. Edge functions writing logs already use the service role key.
