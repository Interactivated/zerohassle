-- Create a global settings table for admin configuration
CREATE TABLE public.global_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  key text NOT NULL UNIQUE,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.global_settings ENABLE ROW LEVEL SECURITY;

-- Only admins can view and modify global settings
CREATE POLICY "Admins can view global settings" 
ON public.global_settings 
FOR SELECT 
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert global settings" 
ON public.global_settings 
FOR INSERT 
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update global settings" 
ON public.global_settings 
FOR UPDATE 
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete global settings" 
ON public.global_settings 
FOR DELETE 
USING (has_role(auth.uid(), 'admin'::app_role));

-- Create updated_at trigger
CREATE TRIGGER update_global_settings_updated_at
BEFORE UPDATE ON public.global_settings
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Insert default test mode setting
INSERT INTO public.global_settings (key, value, description)
VALUES ('test_mode', '{"enabled": false, "simulate_emails": false, "skip_payments": false}'::jsonb, 'Test mode settings for QA testers');

-- Create a table to log simulated emails for review
CREATE TABLE public.simulated_emails (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  body text,
  email_type text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.simulated_emails ENABLE ROW LEVEL SECURITY;

-- Only admins can view simulated emails
CREATE POLICY "Admins can view simulated emails" 
ON public.simulated_emails 
FOR SELECT 
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "System can insert simulated emails" 
ON public.simulated_emails 
FOR INSERT 
WITH CHECK (true);

CREATE POLICY "Admins can delete simulated emails" 
ON public.simulated_emails 
FOR DELETE 
USING (has_role(auth.uid(), 'admin'::app_role));