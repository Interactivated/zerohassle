-- Remove overly permissive policies on storage.objects for chat-attachments
DROP POLICY IF EXISTS "Anyone can upload chat attachments" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can delete their chat attachments" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated users to upload chat attachments" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated users to delete their chat attachments" ON storage.objects;

-- Scoped INSERT: file path's first folder must equal a conversation_id
-- the caller has access to (visitor session match OR authenticated relationship)
CREATE POLICY "Scoped upload to chat-attachments"
ON storage.objects
FOR INSERT
WITH CHECK (
  bucket_id = 'chat-attachments'
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations cc
    WHERE cc.id = ((storage.foldername(objects.name))[1])::uuid
      AND (
        -- Anonymous visitor uploading to their own session's conversation
        (
          auth.uid() IS NULL
          AND cc.user_id IS NULL
          AND cc.visitor_session_id IS NOT NULL
          AND cc.visitor_session_id = ((current_setting('request.headers', true))::json ->> 'x-visitor-session-id')
        )
        -- Authenticated conversation owner
        OR (auth.uid() IS NOT NULL AND cc.user_id = auth.uid())
        -- Widget owner
        OR EXISTS (
          SELECT 1 FROM public.widget_configurations wc
          WHERE wc.id = cc.widget_id AND wc.owner_user_id = auth.uid()
        )
        -- Support agent for the widget
        OR EXISTS (
          SELECT 1 FROM public.support_agents sa
          WHERE sa.widget_id = cc.widget_id AND sa.user_id = auth.uid()
        )
        -- Assigned team member
        OR EXISTS (
          SELECT 1 FROM public.user_widget_assignments uwa
          WHERE uwa.widget_id = cc.widget_id AND uwa.user_id = auth.uid()
        )
        -- Admin
        OR public.has_role(auth.uid(), 'admin'::app_role)
      )
  )
);

-- Scoped DELETE: only widget owners, agents, assigned users, or admins
CREATE POLICY "Scoped delete from chat-attachments"
ON storage.objects
FOR DELETE
USING (
  bucket_id = 'chat-attachments'
  AND auth.uid() IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.chat_conversations cc
    WHERE cc.id = ((storage.foldername(objects.name))[1])::uuid
      AND (
        EXISTS (
          SELECT 1 FROM public.widget_configurations wc
          WHERE wc.id = cc.widget_id AND wc.owner_user_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.support_agents sa
          WHERE sa.widget_id = cc.widget_id AND sa.user_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.user_widget_assignments uwa
          WHERE uwa.widget_id = cc.widget_id AND uwa.user_id = auth.uid()
        )
        OR public.has_role(auth.uid(), 'admin'::app_role)
      )
  )
);