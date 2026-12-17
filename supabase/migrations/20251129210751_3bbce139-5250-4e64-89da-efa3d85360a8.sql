-- Create enum for ticket status
CREATE TYPE ticket_status AS ENUM ('open', 'in_progress', 'resolved', 'closed');

-- Create enum for ticket priority
CREATE TYPE ticket_priority AS ENUM ('low', 'medium', 'high', 'urgent');

-- Create support_tickets table
CREATE TABLE public.support_tickets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  conversation_id UUID REFERENCES public.chat_conversations(id) ON DELETE SET NULL,
  widget_id UUID NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  created_by_user_id UUID,
  created_by_agent_id UUID,
  visitor_email TEXT,
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status ticket_status NOT NULL DEFAULT 'open',
  priority ticket_priority NOT NULL DEFAULT 'medium',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  resolved_at TIMESTAMP WITH TIME ZONE,
  notes TEXT
);

-- Create function to generate ticket number
CREATE OR REPLACE FUNCTION generate_ticket_number(p_widget_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
  v_ticket_number TEXT;
BEGIN
  -- Get count of existing tickets for this widget
  SELECT COUNT(*) INTO v_count
  FROM public.support_tickets
  WHERE widget_id = p_widget_id;
  
  -- Generate ticket number (format: TKT-XXXXX)
  v_ticket_number := 'TKT-' || LPAD((v_count + 1)::TEXT, 5, '0');
  
  RETURN v_ticket_number;
END;
$$;

-- Create trigger to update updated_at
CREATE OR REPLACE FUNCTION update_ticket_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  IF NEW.status IN ('resolved', 'closed') AND OLD.status NOT IN ('resolved', 'closed') THEN
    NEW.resolved_at = now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER update_support_tickets_updated_at
BEFORE UPDATE ON public.support_tickets
FOR EACH ROW
EXECUTE FUNCTION update_ticket_updated_at();

-- Enable RLS
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Visitors can view their own tickets by email"
ON public.support_tickets
FOR SELECT
USING (visitor_email IS NOT NULL AND visitor_email = current_setting('request.jwt.claims', true)::json->>'email');

CREATE POLICY "Visitors can view their own tickets by user_id"
ON public.support_tickets
FOR SELECT
USING (created_by_user_id = auth.uid());

CREATE POLICY "Widget owners can view their widget tickets"
ON public.support_tickets
FOR SELECT
USING (widget_id IN (
  SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
) OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Support agents can view their widget tickets"
ON public.support_tickets
FOR SELECT
USING (widget_id IN (
  SELECT widget_id FROM public.support_agents WHERE user_id = auth.uid()
));

CREATE POLICY "System can insert tickets"
ON public.support_tickets
FOR INSERT
WITH CHECK (true);

CREATE POLICY "Widget owners can update their widget tickets"
ON public.support_tickets
FOR UPDATE
USING (widget_id IN (
  SELECT id FROM public.widget_configurations WHERE owner_user_id = auth.uid()
) OR has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Support agents can update their widget tickets"
ON public.support_tickets
FOR UPDATE
USING (widget_id IN (
  SELECT widget_id FROM public.support_agents WHERE user_id = auth.uid()
));

CREATE POLICY "Admins can view all tickets"
ON public.support_tickets
FOR SELECT
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update all tickets"
ON public.support_tickets
FOR UPDATE
USING (has_role(auth.uid(), 'admin'::app_role));