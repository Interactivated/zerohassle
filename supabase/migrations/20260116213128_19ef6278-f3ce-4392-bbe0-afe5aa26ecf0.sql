-- Allow users to read their own notification logs (for push notification debug panel)
CREATE POLICY "Users can view their own notification logs"
ON public.notification_logs
FOR SELECT
USING (recipient_id = auth.uid());