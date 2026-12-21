-- Tenant schedule, white-label, recipients, chat turn idempotency. Additive + idempotent.
ALTER TABLE public.widget_configurations
  ADD COLUMN IF NOT EXISTS support_timezone text,
  ADD COLUMN IF NOT EXISTS support_schedule jsonb,
  ADD COLUMN IF NOT EXISTS schedule_label text,
  ADD COLUMN IF NOT EXISTS human_handoff_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS lead_recipient_email text,
  ADD COLUMN IF NOT EXISTS brand_name text,
  ADD COLUMN IF NOT EXISTS privacy_url text,
  ADD COLUMN IF NOT EXISTS terms_url text,
  ADD COLUMN IF NOT EXISTS consent_text text,
  ADD COLUMN IF NOT EXISTS white_label boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_from_name text,
  ADD COLUMN IF NOT EXISTS email_from_address text,
  ADD COLUMN IF NOT EXISTS email_reply_to text,
  ADD COLUMN IF NOT EXISTS brand_disclosure text NOT NULL DEFAULT 'hidden';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'widget_configurations_brand_disclosure_chk') THEN
    ALTER TABLE public.widget_configurations ADD CONSTRAINT widget_configurations_brand_disclosure_chk
      CHECK (brand_disclosure IN ('hidden','on_request','open'));
  END IF;
END $$;

ALTER TABLE public.widget_configurations ALTER COLUMN support_hours SET DEFAULT NULL;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS client_message_id text,
  ADD COLUMN IF NOT EXISTS reply_to_client_message_id text;
CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_conv_client_msg_uidx
  ON public.chat_messages (conversation_id, client_message_id) WHERE client_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_messages_conv_reply_to_idx
  ON public.chat_messages (conversation_id, reply_to_client_message_id) WHERE reply_to_client_message_id IS NOT NULL;

ALTER TABLE public.chat_conversations
  ADD COLUMN IF NOT EXISTS consent_notice_at timestamptz;

CREATE TABLE IF NOT EXISTS public.chat_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  widget_id uuid,
  client_message_id text NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','completed','failed')),
  assistant_message_id uuid,
  error_code text,
  error_message text,
  attempts integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, client_message_id)
);
CREATE INDEX IF NOT EXISTS chat_turns_widget_status_idx ON public.chat_turns (widget_id, status, created_at DESC);
GRANT SELECT ON public.chat_turns TO authenticated;
GRANT ALL ON public.chat_turns TO service_role;
ALTER TABLE public.chat_turns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view chat turns" ON public.chat_turns;
CREATE POLICY "Admins can view chat turns" ON public.chat_turns
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE OR REPLACE FUNCTION public.publish_widget_draft(_widget_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_draft jsonb;
  v_allowed text[] := ARRAY[
    'primary_color','position','position_desktop','position_mobile','greeting',
    'auto_open','open_delay','enabled','widget_title','welcome_message',
    'ai_name','ai_specialization','training_data_file_name','training_data_content',
    'knowledge_source_website','crawl_exclude_paths','admin_email',
    'custom_ai_provider','custom_ai_model','custom_ai_api_key_name','use_custom_ai',
    'support_online','support_hours','support_inactivity_timeout','reminder_cooldown_minutes',
    'widget_version','quick_help_tiles','widget_variant','widget_font','default_language',
    'appointment_scheduling_enabled','appointment_calendar_link',
    'tickets_enabled','multi_chat_enabled',
    'ecommerce_feed_url','ecommerce_feed_recurrency',
    'google_drive_connected','google_drive_folder_id',
    'launcher_emoji','support_hours_timezone',
    'support_timezone','support_schedule','schedule_label','human_handoff_enabled',
    'lead_recipient_email','brand_name','privacy_url','terms_url','consent_text',
    'white_label','email_from_name','email_from_address','email_reply_to','brand_disclosure'
  ];
  v_key text;
  v_filtered jsonb := '{}'::jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT (public.is_widget_owner(v_user, _widget_id) OR public.has_role(v_user, 'admin'::app_role)) THEN
    RAISE EXCEPTION 'Not authorized to publish draft for this widget';
  END IF;

  SELECT draft_config INTO v_draft FROM public.widget_configurations WHERE id = _widget_id;
  IF v_draft IS NULL OR v_draft = '{}'::jsonb THEN
    RETURN;
  END IF;

  FOREACH v_key IN ARRAY v_allowed LOOP
    IF v_draft ? v_key THEN
      v_filtered := v_filtered || jsonb_build_object(v_key, v_draft -> v_key);
    END IF;
  END LOOP;

  IF v_filtered = '{}'::jsonb THEN
    UPDATE public.widget_configurations
      SET draft_config = NULL, draft_updated_at = NULL, draft_updated_by = NULL
      WHERE id = _widget_id;
    RETURN;
  END IF;

  UPDATE public.widget_configurations AS w
    SET
      primary_color = COALESCE(v_filtered->>'primary_color', w.primary_color),
      position = COALESCE(v_filtered->>'position', w.position),
      position_desktop = COALESCE(v_filtered->>'position_desktop', w.position_desktop),
      position_mobile = COALESCE(v_filtered->>'position_mobile', w.position_mobile),
      greeting = COALESCE(v_filtered->>'greeting', w.greeting),
      auto_open = COALESCE((v_filtered->>'auto_open')::boolean, w.auto_open),
      open_delay = COALESCE((v_filtered->>'open_delay')::int, w.open_delay),
      enabled = COALESCE((v_filtered->>'enabled')::boolean, w.enabled),
      widget_title = COALESCE(v_filtered->>'widget_title', w.widget_title),
      welcome_message = COALESCE(v_filtered->>'welcome_message', w.welcome_message),
      ai_name = COALESCE(v_filtered->>'ai_name', w.ai_name),
      ai_specialization = COALESCE(v_filtered->>'ai_specialization', w.ai_specialization),
      training_data_file_name = COALESCE(v_filtered->>'training_data_file_name', w.training_data_file_name),
      training_data_content = COALESCE(v_filtered->>'training_data_content', w.training_data_content),
      knowledge_source_website = COALESCE(v_filtered->>'knowledge_source_website', w.knowledge_source_website),
      crawl_exclude_paths = CASE WHEN v_filtered ? 'crawl_exclude_paths'
        THEN ARRAY(SELECT jsonb_array_elements_text(v_filtered->'crawl_exclude_paths'))
        ELSE w.crawl_exclude_paths END,
      admin_email = COALESCE(v_filtered->>'admin_email', w.admin_email),
      custom_ai_provider = COALESCE(v_filtered->>'custom_ai_provider', w.custom_ai_provider),
      custom_ai_model = COALESCE(v_filtered->>'custom_ai_model', w.custom_ai_model),
      custom_ai_api_key_name = COALESCE(v_filtered->>'custom_ai_api_key_name', w.custom_ai_api_key_name),
      use_custom_ai = COALESCE((v_filtered->>'use_custom_ai')::boolean, w.use_custom_ai),
      support_online = COALESCE((v_filtered->>'support_online')::boolean, w.support_online),
      support_hours = COALESCE(v_filtered->>'support_hours', w.support_hours),
      support_inactivity_timeout = COALESCE((v_filtered->>'support_inactivity_timeout')::int, w.support_inactivity_timeout),
      reminder_cooldown_minutes = COALESCE((v_filtered->>'reminder_cooldown_minutes')::int, w.reminder_cooldown_minutes),
      widget_version = COALESCE(v_filtered->>'widget_version', w.widget_version),
      quick_help_tiles = COALESCE(v_filtered->'quick_help_tiles', w.quick_help_tiles),
      widget_variant = COALESCE(v_filtered->>'widget_variant', w.widget_variant),
      widget_font = COALESCE(v_filtered->>'widget_font', w.widget_font),
      default_language = COALESCE(v_filtered->>'default_language', w.default_language),
      appointment_scheduling_enabled = COALESCE((v_filtered->>'appointment_scheduling_enabled')::boolean, w.appointment_scheduling_enabled),
      appointment_calendar_link = COALESCE(v_filtered->>'appointment_calendar_link', w.appointment_calendar_link),
      tickets_enabled = COALESCE((v_filtered->>'tickets_enabled')::boolean, w.tickets_enabled),
      multi_chat_enabled = COALESCE((v_filtered->>'multi_chat_enabled')::boolean, w.multi_chat_enabled),
      ecommerce_feed_url = COALESCE(v_filtered->>'ecommerce_feed_url', w.ecommerce_feed_url),
      ecommerce_feed_recurrency = COALESCE(v_filtered->>'ecommerce_feed_recurrency', w.ecommerce_feed_recurrency),
      google_drive_connected = COALESCE((v_filtered->>'google_drive_connected')::boolean, w.google_drive_connected),
      google_drive_folder_id = COALESCE(v_filtered->>'google_drive_folder_id', w.google_drive_folder_id),
      launcher_emoji = COALESCE(v_filtered->>'launcher_emoji', w.launcher_emoji),
      support_timezone = CASE WHEN v_filtered ? 'support_timezone' THEN v_filtered->>'support_timezone' ELSE w.support_timezone END,
      support_schedule = CASE WHEN v_filtered ? 'support_schedule' THEN NULLIF(v_filtered->'support_schedule', 'null'::jsonb) ELSE w.support_schedule END,
      schedule_label = CASE WHEN v_filtered ? 'schedule_label' THEN v_filtered->>'schedule_label' ELSE w.schedule_label END,
      human_handoff_enabled = COALESCE((v_filtered->>'human_handoff_enabled')::boolean, w.human_handoff_enabled),
      lead_recipient_email = CASE WHEN v_filtered ? 'lead_recipient_email' THEN v_filtered->>'lead_recipient_email' ELSE w.lead_recipient_email END,
      brand_name = CASE WHEN v_filtered ? 'brand_name' THEN v_filtered->>'brand_name' ELSE w.brand_name END,
      privacy_url = CASE WHEN v_filtered ? 'privacy_url' THEN v_filtered->>'privacy_url' ELSE w.privacy_url END,
      terms_url = CASE WHEN v_filtered ? 'terms_url' THEN v_filtered->>'terms_url' ELSE w.terms_url END,
      consent_text = CASE WHEN v_filtered ? 'consent_text' THEN v_filtered->>'consent_text' ELSE w.consent_text END,
      white_label = COALESCE((v_filtered->>'white_label')::boolean, w.white_label),
      email_from_name = CASE WHEN v_filtered ? 'email_from_name' THEN v_filtered->>'email_from_name' ELSE w.email_from_name END,
      email_from_address = CASE WHEN v_filtered ? 'email_from_address' THEN v_filtered->>'email_from_address' ELSE w.email_from_address END,
      email_reply_to = CASE WHEN v_filtered ? 'email_reply_to' THEN v_filtered->>'email_reply_to' ELSE w.email_reply_to END,
      brand_disclosure = CASE WHEN v_filtered->>'brand_disclosure' IN ('hidden','on_request','open') THEN v_filtered->>'brand_disclosure' ELSE w.brand_disclosure END,
      draft_config = NULL,
      draft_updated_at = NULL,
      draft_updated_by = NULL
    WHERE w.id = _widget_id;
END;
$$;

-- Placeholder email: self-hosters should replace 'leads@example.com' with their own lead recipient address
UPDATE public.widget_configurations SET lead_recipient_email = 'leads@example.com' WHERE lead_recipient_email IS NULL;

UPDATE public.widget_configurations SET white_label = false
  WHERE domain IN ('zerohassle.ai','zerohassle-ai.lovable.app','zero-hassle-landing.lovable.app','id-preview--954ec40e-3a7d-4866-9f98-21ccb71d20a5.lovable.app','default');

-- zerohassle.dev: white-labelled everywhere, provider disclosed only when explicitly asked.
UPDATE public.widget_configurations SET white_label = true, brand_disclosure = 'on_request' WHERE domain = 'zerohassle.dev';
-- Every non-white-label tenant keeps today's behaviour; everything else stays 'hidden' (column default).
UPDATE public.widget_configurations SET brand_disclosure = 'open' WHERE white_label = false AND brand_disclosure <> 'open';

UPDATE public.widget_configurations SET
  lead_recipient_email = 'shop@babashop.nl',
  brand_name = 'Babashop',
  white_label = true,
  human_handoff_enabled = false,
  support_timezone = 'Europe/Amsterdam',
  support_schedule = '{"mon":[{"open":"13:00","close":"18:00"}],"tue":[{"open":"10:00","close":"18:00"}],"wed":[{"open":"10:00","close":"18:00"}],"thu":[{"open":"10:00","close":"18:00"}],"fri":[{"open":"10:00","close":"18:00"}],"sat":[{"open":"10:00","close":"17:00"}],"sun":[]}'::jsonb,
  schedule_label = 'Openingstijden winkel en telefoon (043-3253902)',
  privacy_url = 'https://www.babashop.nl/voorwaarden',
  terms_url = 'https://www.babashop.nl/voorwaarden',
  email_from_name = 'Babashop',
  email_reply_to = 'shop@babashop.nl'
WHERE id = '53fcff50-ceaf-48d4-a5c7-772bcf1e6b95';

UPDATE public.widget_configurations SET lead_recipient_email = 'admin@tabrizi.com' WHERE domain = 'magento.tab.dev-interactivated.me';
UPDATE public.widget_configurations SET lead_recipient_email = 'web@phantazein.com' WHERE domain = 'phantazein.com';
UPDATE public.widget_configurations SET privacy_url = 'https://interactivated.me/privacy-policy', brand_name = 'Interactivated'
  WHERE domain LIKE 'interactivated-landing-play.lovable.app%';