
-- Tighten subscriptions self-insert; remove self-update; restrict chat_knowledge_base; tighten passkey_challenges insert

DROP POLICY IF EXISTS "Users can insert their own subscription" ON public.subscriptions;
CREATE POLICY "Users can insert own free subscription"
  ON public.subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND plan_type = 'free'
    AND widget_limit = 1
    AND status = 'active'
    AND stripe_customer_id IS NULL
    AND stripe_subscription_id IS NULL
    AND trial_ends_at IS NULL
  );

DROP POLICY IF EXISTS "Users can update their own subscription" ON public.subscriptions;
-- Subscription mutations are now handled exclusively by service-role edge functions / admin policies.

DROP POLICY IF EXISTS "Authenticated users can view knowledge base" ON public.chat_knowledge_base;
CREATE POLICY "Admins can view knowledge base"
  ON public.chat_knowledge_base
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Users can create own challenges" ON public.passkey_challenges;
-- All passkey challenge inserts go through service-role edge functions; no direct client inserts permitted.
