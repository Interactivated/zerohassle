-- Create email_delivery_logs table to track all automated email sends
CREATE TABLE public.email_delivery_logs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  email_type TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_message_id TEXT,
  error_message TEXT,
  source_function TEXT NOT NULL,
  metadata JSONB DEFAULT '{}',
  user_id UUID,
  widget_id UUID REFERENCES public.widget_configurations(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  sent_at TIMESTAMP WITH TIME ZONE
);

-- Add comments for clarity
COMMENT ON TABLE public.email_delivery_logs IS 'Tracks all automated email deliveries for monitoring and debugging';
COMMENT ON COLUMN public.email_delivery_logs.email_type IS 'Type of email: trial_warning, trial_expired, welcome, password_reset, ticket_notification, daily_recap, etc.';
COMMENT ON COLUMN public.email_delivery_logs.status IS 'Delivery status: pending, sent, failed, bounced';
COMMENT ON COLUMN public.email_delivery_logs.source_function IS 'Name of the edge function that sent the email';

-- Create indexes for efficient querying
CREATE INDEX idx_email_delivery_logs_created_at ON public.email_delivery_logs(created_at DESC);
CREATE INDEX idx_email_delivery_logs_email_type ON public.email_delivery_logs(email_type);
CREATE INDEX idx_email_delivery_logs_status ON public.email_delivery_logs(status);
CREATE INDEX idx_email_delivery_logs_recipient ON public.email_delivery_logs(recipient_email);

-- Enable RLS
ALTER TABLE public.email_delivery_logs ENABLE ROW LEVEL SECURITY;

-- Only admins can view email delivery logs
CREATE POLICY "Admins can view all email delivery logs"
  ON public.email_delivery_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Allow service role to insert logs (edge functions use service role)
CREATE POLICY "Service role can insert email logs"
  ON public.email_delivery_logs
  FOR INSERT
  WITH CHECK (true);

-- Admins can delete old logs for cleanup
CREATE POLICY "Admins can delete email logs"
  ON public.email_delivery_logs
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );