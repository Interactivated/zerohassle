-- Create table for storing ticket access OTPs
CREATE TABLE public.ticket_access_otps (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email TEXT NOT NULL,
  otp_code TEXT NOT NULL,
  widget_id UUID NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (now() + interval '10 minutes'),
  verified BOOLEAN NOT NULL DEFAULT false,
  used_at TIMESTAMP WITH TIME ZONE
);

-- Enable RLS
ALTER TABLE public.ticket_access_otps ENABLE ROW LEVEL SECURITY;

-- Create index for faster lookups
CREATE INDEX idx_ticket_access_otps_email ON public.ticket_access_otps(email);
CREATE INDEX idx_ticket_access_otps_expires ON public.ticket_access_otps(expires_at);

-- Create function to clean up expired OTPs (can be called periodically)
CREATE OR REPLACE FUNCTION public.cleanup_expired_otps()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.ticket_access_otps WHERE expires_at < now();
END;
$$;