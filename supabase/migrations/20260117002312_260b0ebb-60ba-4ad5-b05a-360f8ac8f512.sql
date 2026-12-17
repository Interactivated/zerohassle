-- Update generate_ticket_number function with retry mechanism and random suffix for race conditions
CREATE OR REPLACE FUNCTION public.generate_ticket_number(p_widget_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max_number INTEGER;
  v_ticket_number TEXT;
  v_attempts INTEGER := 0;
  v_max_attempts INTEGER := 5;
  v_random_suffix TEXT;
BEGIN
  LOOP
    v_attempts := v_attempts + 1;
    
    -- Get the MAX ticket number globally
    SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(ticket_number, '^TKT-(\d+).*$', '\1'), '') AS INTEGER)), 0) INTO v_max_number
    FROM public.support_tickets
    WHERE ticket_number ~ '^TKT-\d+';
    
    -- Generate base ticket number
    v_ticket_number := 'TKT-' || LPAD((v_max_number + 1)::TEXT, 5, '0');
    
    -- On retry attempts, add a random suffix to ensure uniqueness
    IF v_attempts > 1 THEN
      v_random_suffix := '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 4);
      v_ticket_number := v_ticket_number || v_random_suffix;
    END IF;
    
    -- Check if this ticket number already exists
    IF NOT EXISTS (SELECT 1 FROM public.support_tickets WHERE ticket_number = v_ticket_number) THEN
      RETURN v_ticket_number;
    END IF;
    
    -- Exit if max attempts reached
    IF v_attempts >= v_max_attempts THEN
      -- Last resort: always add random suffix
      v_random_suffix := '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
      RETURN 'TKT-' || LPAD((v_max_number + 1)::TEXT, 5, '0') || v_random_suffix;
    END IF;
  END LOOP;
END;
$$;