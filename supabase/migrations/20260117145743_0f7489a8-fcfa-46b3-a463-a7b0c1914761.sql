-- Table for tracking user consent (GDPR compliance)
CREATE TABLE public.consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_type text NOT NULL, -- 'terms', 'privacy', 'marketing', 'cookies_analytics', 'cookies_marketing'
  version text NOT NULL, -- policy version
  consented boolean NOT NULL,
  consented_at timestamptz DEFAULT now(),
  ip_address text,
  user_agent text,
  created_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;

-- Users can view their own consent records
CREATE POLICY "Users can view their own consent records"
ON public.consent_records
FOR SELECT
USING (auth.uid() = user_id);

-- Users can insert their own consent records
CREATE POLICY "Users can insert their own consent records"
ON public.consent_records
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Table for data deletion requests with grace period (GDPR compliance)
CREATE TABLE public.deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email text NOT NULL,
  requested_at timestamptz DEFAULT now(),
  scheduled_deletion_at timestamptz NOT NULL,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled', 'completed')),
  completed_at timestamptz,
  created_at timestamptz DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;

-- Users can view their own deletion requests
CREATE POLICY "Users can view their own deletion requests"
ON public.deletion_requests
FOR SELECT
USING (auth.uid() = user_id);

-- Users can insert their own deletion requests
CREATE POLICY "Users can insert their own deletion requests"
ON public.deletion_requests
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can update their own deletion requests (to cancel)
CREATE POLICY "Users can update their own deletion requests"
ON public.deletion_requests
FOR UPDATE
USING (auth.uid() = user_id);

-- Create index for faster queries
CREATE INDEX idx_consent_records_user_id ON public.consent_records(user_id);
CREATE INDEX idx_consent_records_type ON public.consent_records(consent_type);
CREATE INDEX idx_deletion_requests_user_id ON public.deletion_requests(user_id);
CREATE INDEX idx_deletion_requests_status ON public.deletion_requests(status);