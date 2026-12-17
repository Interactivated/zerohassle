-- Remove the overly permissive policy that exposes customer PII
DROP POLICY "Widget owners can view their widget notification logs" ON public.notification_logs;

-- Update the admin policy to use the has_role function properly (current one uses direct table query)
DROP POLICY "Admins can view notification logs" ON public.notification_logs;

CREATE POLICY "Admins can view all notification logs"
ON public.notification_logs
FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'admin'));

-- Create a secure view for widget owners that masks sensitive PII
-- This allows them to see notification activity without exposing customer contact details
DROP VIEW IF EXISTS public.notification_logs_widget_summary;

CREATE VIEW public.notification_logs_widget_summary
WITH (security_invoker = on) AS
SELECT 
  nl.id,
  nl.widget_id,
  nl.notification_type,
  -- Mask email: show only first 2 chars and domain
  CASE 
    WHEN nl.recipient_email IS NOT NULL AND nl.recipient_email LIKE '%@%' 
    THEN CONCAT(LEFT(nl.recipient_email, 2), '***@', SPLIT_PART(nl.recipient_email, '@', 2))
    ELSE NULL
  END as recipient_email_masked,
  -- Mask phone: show only last 4 digits
  CASE 
    WHEN nl.recipient_phone IS NOT NULL 
    THEN CONCAT('***-***-', RIGHT(nl.recipient_phone, 4))
    ELSE NULL
  END as recipient_phone_masked,
  nl.subject,
  nl.provider,
  nl.success,
  nl.error_message,
  nl.created_at
FROM public.notification_logs nl
WHERE nl.widget_id IN (
  SELECT wc.id 
  FROM public.widget_configurations wc 
  WHERE wc.owner_user_id = auth.uid()
);

-- Grant access to the view for authenticated users
GRANT SELECT ON public.notification_logs_widget_summary TO authenticated;