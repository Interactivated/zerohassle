-- Add defense-in-depth RLS policies for ticket_access_otps table
-- This table should only be accessible via edge functions (service role)
-- Direct client access is blocked to prevent OTP enumeration/manipulation

-- Policy: Block all direct access - only service role can manage OTPs
-- Service role bypasses RLS automatically, so these policies effectively 
-- deny all access from regular client connections (anon/authenticated)

CREATE POLICY "Deny direct select on OTPs"
ON public.ticket_access_otps
FOR SELECT
TO anon, authenticated
USING (false);

CREATE POLICY "Deny direct insert on OTPs"
ON public.ticket_access_otps
FOR INSERT
TO anon, authenticated
WITH CHECK (false);

CREATE POLICY "Deny direct update on OTPs"
ON public.ticket_access_otps
FOR UPDATE
TO anon, authenticated
USING (false)
WITH CHECK (false);

CREATE POLICY "Deny direct delete on OTPs"
ON public.ticket_access_otps
FOR DELETE
TO anon, authenticated
USING (false);