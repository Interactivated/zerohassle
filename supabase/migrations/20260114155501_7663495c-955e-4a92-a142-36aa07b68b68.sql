-- Add last_synced_at column for both Google Drive and website knowledge sources
ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS google_drive_last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS website_last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

-- Add widget_id column to knowledge_documents to link documents to specific widgets
ALTER TABLE public.knowledge_documents
ADD COLUMN IF NOT EXISTS widget_id UUID REFERENCES public.widget_configurations(id) ON DELETE CASCADE;

-- Add source_type column to distinguish between Google Drive and website-scraped content
ALTER TABLE public.knowledge_documents
ADD COLUMN IF NOT EXISTS source_type TEXT DEFAULT 'google_drive' CHECK (source_type IN ('google_drive', 'website'));

-- Add source_url column for website-scraped content
ALTER TABLE public.knowledge_documents
ADD COLUMN IF NOT EXISTS source_url TEXT DEFAULT NULL;