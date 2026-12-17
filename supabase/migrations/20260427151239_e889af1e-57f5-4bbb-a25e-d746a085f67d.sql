-- Drop the previous open policies
DROP POLICY IF EXISTS "Authenticated and visitors can receive realtime" ON realtime.messages;
DROP POLICY IF EXISTS "Authenticated and visitors can send realtime" ON realtime.messages;

-- SELECT (receive): allow both authenticated and anon to subscribe.
-- Postgres_changes events are still filtered by RLS on the source tables
-- (admin_audit_log, push_subscriptions, chat_messages, etc.), so sensitive
-- row data is never delivered to unauthorized subscribers.
CREATE POLICY "Receive realtime events"
ON realtime.messages
FOR SELECT
TO authenticated, anon
USING (true);

-- INSERT (send broadcast/presence): restrict to authenticated users only.
-- This prevents anonymous clients from publishing arbitrary broadcast or
-- presence events on any topic. Visitor-side widget flows rely on
-- postgres_changes (SELECT), not on sending broadcasts.
CREATE POLICY "Authenticated users can send realtime"
ON realtime.messages
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL);