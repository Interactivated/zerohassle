-- Create notification audit log table
CREATE TABLE public.notification_logs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  notification_type TEXT NOT NULL,
  recipient_id UUID,
  recipient_email TEXT,
  recipient_phone TEXT,
  widget_id UUID REFERENCES public.widget_configurations(id),
  subject TEXT,
  body TEXT,
  provider TEXT,
  provider_response JSONB,
  success BOOLEAN NOT NULL DEFAULT false,
  error_message TEXT,
  metadata JSONB
);

-- Enable RLS
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

-- Admins can view all logs
CREATE POLICY "Admins can view notification logs"
ON public.notification_logs
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

-- Widget admins can view logs for their widgets
CREATE POLICY "Widget admins can view their widget notification logs"
ON public.notification_logs
FOR SELECT
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
);

-- Service role can insert logs (edge functions)
CREATE POLICY "Service role can insert notification logs"
ON public.notification_logs
FOR INSERT
WITH CHECK (true);

-- Create indexes for faster queries
CREATE INDEX idx_notification_logs_created_at ON public.notification_logs(created_at DESC);
CREATE INDEX idx_notification_logs_widget_id ON public.notification_logs(widget_id);
CREATE INDEX idx_notification_logs_type ON public.notification_logs(notification_type);
CREATE INDEX idx_notification_logs_success ON public.notification_logs(success);