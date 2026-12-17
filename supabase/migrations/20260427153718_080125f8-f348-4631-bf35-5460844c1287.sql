
-- 1. Tighten chat_messages INSERT to require visitor session header for anonymous conversations
DROP POLICY IF EXISTS "Users can create messages" ON public.chat_messages;

CREATE POLICY "Users and scoped visitors can create messages"
ON public.chat_messages
FOR INSERT
TO public
WITH CHECK (
  conversation_id IN (
    SELECT cc.id
    FROM public.chat_conversations cc
    WHERE
      (cc.user_id IS NOT NULL AND cc.user_id = auth.uid())
      OR (
        cc.user_id IS NULL
        AND cc.visitor_session_id IS NOT NULL
        AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
      )
  )
);

-- 2. Drop plaintext API key column from widget_configurations
ALTER TABLE public.widget_configurations DROP COLUMN IF EXISTS custom_ai_api_key;

-- Drop helper function that referenced the removed column
DROP FUNCTION IF EXISTS public.widget_has_custom_ai_api_key(uuid);

-- 3. Revoke EXECUTE from anon/authenticated on sensitive SECURITY DEFINER functions
-- Admin-only functions (still callable via service role / postgres)
REVOKE EXECUTE ON FUNCTION public.admin_update_user_plan(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_update_widget_limit(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;

-- Maintenance / cron-only functions
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_otps() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_passkey_challenges() FROM PUBLIC, anon, authenticated;

-- Trigger function (should never be called directly)
REVOKE EXECUTE ON FUNCTION public.handle_widget_owner_as_agent() FROM PUBLIC, anon, authenticated;

-- Bulk product URL extractor (used by edge functions only)
REVOKE EXECUTE ON FUNCTION public.get_widget_product_urls(uuid) FROM PUBLIC, anon, authenticated;
