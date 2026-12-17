
-- Enable RLS on realtime.messages (Realtime Authorization)
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

-- Allow authenticated users and anonymous chat visitors to receive Realtime
-- messages. Underlying table RLS still controls which postgres_changes rows
-- are actually delivered (admin_audit_log -> admins only, push_subscriptions
-- -> owner only, etc.), so this policy is safe.
CREATE POLICY "Authenticated and visitors can receive realtime"
ON realtime.messages
FOR SELECT
TO authenticated, anon
USING (true);

-- Allow the same roles to send broadcast/presence events. Channel topics used
-- by the app (typing-broadcast:*, read-receipts:*, ticket-*, support-*,
-- admin-conv:*, insights-*, support-session:*) are scoped per conversation
-- or per dashboard and do not carry sensitive payloads on their own.
CREATE POLICY "Authenticated and visitors can send realtime"
ON realtime.messages
FOR INSERT
TO authenticated, anon
WITH CHECK (true);
