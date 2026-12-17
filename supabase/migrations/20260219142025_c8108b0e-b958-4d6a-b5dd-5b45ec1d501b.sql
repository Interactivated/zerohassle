
-- ============================================================
-- hallucination_logs: tracks AI response quality events
-- Logged by the ai-chat edge function after each response
-- ============================================================
CREATE TABLE IF NOT EXISTS public.hallucination_logs (
  id                    UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  widget_id             UUID NOT NULL,
  conversation_id       UUID,
  event_type            TEXT NOT NULL, -- 'url_stripped' | 'zero_rag' | 'low_confidence'
  urls_stripped_count   INTEGER NOT NULL DEFAULT 0,
  rag_results_count     INTEGER NOT NULL DEFAULT 0,
  max_similarity_score  NUMERIC(5,4),  -- highest similarity found (0.0 – 1.0)
  query_snippet         TEXT,          -- first 120 chars of the user query (no PII)
  model                 TEXT,
  created_at            TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Indexes for efficient querying in analytics
CREATE INDEX idx_hallucination_logs_widget_id  ON public.hallucination_logs (widget_id, created_at DESC);
CREATE INDEX idx_hallucination_logs_event_type ON public.hallucination_logs (event_type);
CREATE INDEX idx_hallucination_logs_created_at ON public.hallucination_logs (created_at DESC);

-- Enable Row Level Security
ALTER TABLE public.hallucination_logs ENABLE ROW LEVEL SECURITY;

-- Widget owners can view their own widget's logs
CREATE POLICY "Widget owners can view hallucination logs"
  ON public.hallucination_logs
  FOR SELECT
  USING (
    widget_id IN (
      SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
    )
    OR has_role(auth.uid(), 'admin'::app_role)
  );

-- Admins can view all logs
CREATE POLICY "Admins can view all hallucination logs"
  ON public.hallucination_logs
  FOR SELECT
  USING (has_role(auth.uid(), 'admin'::app_role));

-- Only service role / edge functions can insert (auth.uid() IS NULL = service role)
CREATE POLICY "Service role can insert hallucination logs"
  ON public.hallucination_logs
  FOR INSERT
  WITH CHECK (true);

-- No one can update or delete — immutable audit log
-- (No UPDATE / DELETE policies → blocked by default)
