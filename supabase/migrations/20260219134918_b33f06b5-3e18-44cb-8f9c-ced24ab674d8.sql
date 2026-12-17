
-- Create a fast RPC to extract product URLs from csv_knowledge_data without fetching full content_text
-- This returns only the product_url values from row_data JSON, avoiding massive payload transfer
CREATE OR REPLACE FUNCTION get_widget_product_urls(p_widget_id uuid)
RETURNS TABLE(product_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT DISTINCT 
    trim(both '"' from (row_data->>'product_url')) AS product_url
  FROM csv_knowledge_data
  WHERE widget_id = p_widget_id
    AND row_data->>'product_url' IS NOT NULL
    AND row_data->>'product_url' != ''
    AND row_data->>'product_url' != 'NULL'
    AND (row_data->>'product_url') ILIKE 'http%'
  LIMIT 50000;
$$;

-- Grant execute to service_role and anon
GRANT EXECUTE ON FUNCTION get_widget_product_urls(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION get_widget_product_urls(uuid) TO anon;
GRANT EXECUTE ON FUNCTION get_widget_product_urls(uuid) TO authenticated;
