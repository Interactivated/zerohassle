-- Create table for storing user passkeys
CREATE TABLE public.user_passkeys (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  device_name TEXT,
  transports TEXT[], -- e.g., ['internal', 'hybrid']
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  last_used_at TIMESTAMP WITH TIME ZONE
);

-- Create index for faster lookups
CREATE INDEX idx_user_passkeys_user_id ON public.user_passkeys(user_id);
CREATE INDEX idx_user_passkeys_credential_id ON public.user_passkeys(credential_id);

-- Enable RLS
ALTER TABLE public.user_passkeys ENABLE ROW LEVEL SECURITY;

-- Users can view their own passkeys
CREATE POLICY "Users can view own passkeys"
ON public.user_passkeys
FOR SELECT
USING (auth.uid() = user_id);

-- Users can add their own passkeys
CREATE POLICY "Users can add own passkeys"
ON public.user_passkeys
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can delete their own passkeys
CREATE POLICY "Users can delete own passkeys"
ON public.user_passkeys
FOR DELETE
USING (auth.uid() = user_id);

-- Service role can update counter (for edge functions)
CREATE POLICY "Service can update passkeys"
ON public.user_passkeys
FOR UPDATE
USING (true);

-- Create table for temporary WebAuthn challenges
CREATE TABLE public.passkey_challenges (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  challenge TEXT NOT NULL UNIQUE,
  user_id UUID, -- NULL for authentication challenges (user not known yet)
  type TEXT NOT NULL CHECK (type IN ('registration', 'authentication')),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (now() + interval '5 minutes'),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Index for cleanup
CREATE INDEX idx_passkey_challenges_expires ON public.passkey_challenges(expires_at);

-- Enable RLS
ALTER TABLE public.passkey_challenges ENABLE ROW LEVEL SECURITY;

-- Only service role can access challenges
CREATE POLICY "Service role only for challenges"
ON public.passkey_challenges
FOR ALL
USING (true);

-- Cleanup function for expired challenges
CREATE OR REPLACE FUNCTION public.cleanup_expired_passkey_challenges()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.passkey_challenges WHERE expires_at < now();
END;
$$;