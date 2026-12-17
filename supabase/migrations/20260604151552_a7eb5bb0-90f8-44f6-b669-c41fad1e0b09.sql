
ALTER TABLE public.widget_configurations
  ADD COLUMN IF NOT EXISTS draft_config jsonb,
  ADD COLUMN IF NOT EXISTS draft_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS draft_updated_by uuid;

-- Allowed draft keys (presentation/behavior only — never auth/routing/secret fields)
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
    'launcher_emoji','support_hours_timezone'
  ];
  v_key text;
  v_sql text;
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

  -- Whitelist: only keep allowed keys from draft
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

  -- Apply filtered draft using jsonb_populate_record onto the existing row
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
      draft_config = NULL,
      draft_updated_at = NULL,
      draft_updated_by = NULL
    WHERE w.id = _widget_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.discard_widget_draft(_widget_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT (public.is_widget_owner(v_user, _widget_id) OR public.has_role(v_user, 'admin'::app_role)) THEN
    RAISE EXCEPTION 'Not authorized to discard draft for this widget';
  END IF;

  UPDATE public.widget_configurations
    SET draft_config = NULL, draft_updated_at = NULL, draft_updated_by = NULL
    WHERE id = _widget_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.publish_widget_draft(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.discard_widget_draft(uuid) TO authenticated;
