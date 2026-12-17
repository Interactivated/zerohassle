-- Fix the generate_ticket_number function to use GLOBAL count, not per-widget count
-- This ensures ticket numbers are unique across all widgets

CREATE OR REPLACE FUNCTION public.generate_ticket_number(p_widget_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max_number INTEGER;
  v_ticket_number TEXT;
BEGIN
  -- Get the MAX ticket number globally (not per widget)
  -- Extract the numeric portion from existing ticket numbers
  SELECT COALESCE(MAX(
    CAST(NULLIF(regexp_replace(ticket_number, '^TKT-', ''), '') AS INTEGER)
  ), 0) INTO v_max_number
  FROM public.support_tickets;
  
  -- Generate next ticket number (format: TKT-XXXXX)
  v_ticket_number := 'TKT-' || LPAD((v_max_number + 1)::TEXT, 5, '0');
  
  RETURN v_ticket_number;
END;
$$;