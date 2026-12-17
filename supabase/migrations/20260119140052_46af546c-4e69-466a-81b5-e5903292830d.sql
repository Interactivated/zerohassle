-- Fix the overly permissive update policy on user_passkeys
-- Drop the old policy
DROP POLICY IF EXISTS "Service can update passkeys" ON public.user_passkeys;

-- The counter update will be done via service role in edge functions
-- No public update policy needed - edge functions use service role key