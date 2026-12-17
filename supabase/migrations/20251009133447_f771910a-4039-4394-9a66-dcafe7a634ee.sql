-- Create IP whitelist table
CREATE TABLE public.ip_whitelist (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ip_address TEXT NOT NULL UNIQUE,
  description TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.ip_whitelist ENABLE ROW LEVEL SECURITY;

-- Allow anyone to view enabled IPs (needed for edge function)
CREATE POLICY "Anyone can view enabled IPs"
ON public.ip_whitelist
FOR SELECT
USING (enabled = true);

-- Only authenticated users can manage IPs
CREATE POLICY "Authenticated users can insert IPs"
ON public.ip_whitelist
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can update IPs"
ON public.ip_whitelist
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can delete IPs"
ON public.ip_whitelist
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL);

-- Insert default whitelist for your-domain.example
INSERT INTO public.ip_whitelist (ip_address, description, enabled)
VALUES ('your-domain.example', 'Default - ZeroHassle website', true);