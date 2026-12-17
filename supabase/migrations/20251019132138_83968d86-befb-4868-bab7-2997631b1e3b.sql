-- Create support_sessions table to track human support requests
CREATE TABLE public.support_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  widget_id uuid NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  joined_at timestamp with time zone,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Add indexes for performance
CREATE INDEX idx_support_sessions_status ON public.support_sessions(status);
CREATE INDEX idx_support_sessions_admin ON public.support_sessions(admin_user_id);
CREATE INDEX idx_support_sessions_widget ON public.support_sessions(widget_id);
CREATE INDEX idx_support_sessions_conversation ON public.support_sessions(conversation_id);

-- Enable RLS
ALTER TABLE public.support_sessions ENABLE ROW LEVEL SECURITY;

-- RLS Policies for support_sessions
CREATE POLICY "PLUS users can view their widget support sessions"
  ON public.support_sessions FOR SELECT
  TO authenticated
  USING (
    widget_id IN (
      SELECT id FROM public.widget_configurations 
      WHERE owner_user_id = auth.uid()
    )
    OR admin_user_id = auth.uid()
    OR has_role(auth.uid(), 'admin'::app_role)
  );

CREATE POLICY "PLUS users can update their support sessions"
  ON public.support_sessions FOR UPDATE
  TO authenticated
  USING (
    widget_id IN (
      SELECT id FROM public.widget_configurations 
      WHERE owner_user_id = auth.uid()
    )
    OR has_role(auth.uid(), 'admin'::app_role)
  );

CREATE POLICY "System can insert support sessions"
  ON public.support_sessions FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- Add columns to chat_messages to distinguish human agent messages
ALTER TABLE public.chat_messages 
ADD COLUMN is_human_agent boolean DEFAULT false,
ADD COLUMN agent_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX idx_chat_messages_human_agent ON public.chat_messages(is_human_agent);

-- Add widget_id to chat_conversations
ALTER TABLE public.chat_conversations
ADD COLUMN widget_id uuid REFERENCES public.widget_configurations(id) ON DELETE SET NULL;

-- Backfill widget_id from source_domain
UPDATE public.chat_conversations cc
SET widget_id = wc.id
FROM public.widget_configurations wc
WHERE cc.source_domain = wc.domain
AND cc.widget_id IS NULL;

CREATE INDEX idx_chat_conversations_widget ON public.chat_conversations(widget_id);

-- Enable realtime for support sessions
ALTER PUBLICATION supabase_realtime ADD TABLE public.support_sessions;

-- Enable realtime for chat messages
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;

-- Enable realtime for chat conversations
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_conversations;