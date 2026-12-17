-- Fix generate_ticket_number to use per-widget count instead of global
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
  -- Get count of existing tickets for THIS WIDGET only
  SELECT COUNT(*) INTO v_count
  FROM public.support_tickets
  WHERE widget_id = p_widget_id;
  
  -- Generate ticket number (format: TKT-XXXXX)
  v_ticket_number := 'TKT-' || LPAD((v_count + 1)::TEXT, 5, '0');
  
  RETURN v_ticket_number;
END;
$function$;