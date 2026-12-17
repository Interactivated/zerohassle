-- FIX CRITICAL SECURITY ISSUES

-- 1. Fix passkey_challenges - should only be accessible by service role
DROP POLICY IF EXISTS "Service role only for challenges" ON public.passkey_challenges;

-- Create proper policies for passkey_challenges
-- Users can only see their own challenges (for registration/auth flows that need it)
CREATE POLICY "Users can view own challenges" 
ON public.passkey_challenges 
FOR SELECT 
USING (auth.uid() = user_id);

-- Insert is typically done server-side, but users need to create their own challenges
CREATE POLICY "Users can create own challenges" 
ON public.passkey_challenges 
FOR INSERT 
WITH CHECK (auth.uid() = user_id OR user_id IS NULL);

-- Delete old challenges - users can delete their own
CREATE POLICY "Users can delete own challenges" 
ON public.passkey_challenges 
FOR DELETE 
USING (auth.uid() = user_id);

-- 2. Fix ip_whitelist - should only be viewable by admins
DROP POLICY IF EXISTS "Authenticated users can view enabled IPs" ON public.ip_whitelist;
DROP POLICY IF EXISTS "Authenticated users can insert IPs" ON public.ip_whitelist;
DROP POLICY IF EXISTS "Authenticated users can update IPs" ON public.ip_whitelist;
DROP POLICY IF EXISTS "Authenticated users can delete IPs" ON public.ip_whitelist;

-- Only admins can view/manage ip_whitelist
CREATE POLICY "Admins can view ip_whitelist" 
ON public.ip_whitelist 
FOR SELECT 
USING (public.is_admin(auth.uid()));

CREATE POLICY "Admins can insert ip_whitelist" 
ON public.ip_whitelist 
FOR INSERT 
WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Admins can update ip_whitelist" 
ON public.ip_whitelist 
FOR UPDATE 
USING (public.is_admin(auth.uid()));

CREATE POLICY "Admins can delete ip_whitelist" 
ON public.ip_whitelist 
FOR DELETE 
USING (public.is_admin(auth.uid()));