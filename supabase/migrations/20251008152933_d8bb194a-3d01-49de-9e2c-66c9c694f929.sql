-- Create chat_knowledge_base table
CREATE TABLE public.chat_knowledge_base (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  site TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.chat_knowledge_base ENABLE ROW LEVEL SECURITY;

-- Create policy for public read access (anyone can view knowledge base)
CREATE POLICY "Anyone can view knowledge base" 
ON public.chat_knowledge_base 
FOR SELECT 
USING (true);

-- Insert test entries from spreadsheet
INSERT INTO public.chat_knowledge_base (site, url, description, type) VALUES
('example', 'https://www.example.test/case-studies/example-case', 'Sample help page', 'page'),
('example-shop', 'https://example-shop.test/products/classic-boot', 'Sample product page', 'product');