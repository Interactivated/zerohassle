-- Add video_url column to knowledge_documents for video content support
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS video_url TEXT;

-- Add video_thumbnail column for video preview images
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS video_thumbnail TEXT;

-- Add content_type column to distinguish article types (text, video, mixed)
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS content_type TEXT DEFAULT 'text';

-- Add description field for article summaries
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS description TEXT;

-- Add is_published flag to control visibility
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT true;

-- Add category for organizing articles
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS category TEXT;

-- Add tags for searchability
ALTER TABLE public.knowledge_documents 
ADD COLUMN IF NOT EXISTS tags TEXT[];