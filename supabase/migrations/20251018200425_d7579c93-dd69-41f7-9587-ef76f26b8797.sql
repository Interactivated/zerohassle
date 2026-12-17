-- Fix search_path for update_csv_knowledge_updated_at function
CREATE OR REPLACE FUNCTION update_csv_knowledge_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;