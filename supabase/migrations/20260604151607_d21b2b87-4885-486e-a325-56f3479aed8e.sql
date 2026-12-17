
REVOKE EXECUTE ON FUNCTION public.publish_widget_draft(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.discard_widget_draft(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_widget_draft(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.discard_widget_draft(uuid) TO authenticated;
