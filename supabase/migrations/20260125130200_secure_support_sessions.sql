-- Strengthen support session access with a security definer RPC
-- Allows clients to fetch sessions without requiring service role, while enforcing ownership/roles

CREATE OR REPLACE FUNCTION public.secure_get_support_session_by_conversation(
  _conversation_id uuid
)
RETURNS SETOF public.support_sessions
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT ss.*
  FROM public.support_sessions ss
  WHERE ss.conversation_id = _conversation_id
    AND (
      user_owns_widget(auth.uid(), ss.widget_id)
      OR user_is_agent_for_widget(auth.uid(), ss.widget_id)
      OR ss.admin_user_id = auth.uid()
      OR has_role(auth.uid(), 'admin'::app_role)
    );
$$;

GRANT EXECUTE ON FUNCTION public.secure_get_support_session_by_conversation(uuid) TO authenticated;
