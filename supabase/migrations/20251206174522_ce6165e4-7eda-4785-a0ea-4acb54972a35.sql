-- Fix generate_ticket_number to use global count instead of per-widget
CREATE OR REPLACE FUNCTION public.generate_ticket_number(p_widget_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count INTEGER;
  v_ticket_number TEXT;
BEGIN
  -- Get count of ALL existing tickets (global, not per-widget)
  SELECT COUNT(*) INTO v_count
  FROM public.support_tickets;
  
  -- Generate ticket number (format: TKT-XXXXX)
  v_ticket_number := 'TKT-' || LPAD((v_count + 1)::TEXT, 5, '0');
  
  RETURN v_ticket_number;
END;
$function$;