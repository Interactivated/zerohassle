-- Step 1: Drop the embedding column that depends on vector type
ALTER TABLE public.knowledge_documents DROP COLUMN IF EXISTS embedding;

-- Step 2: Move vector extension to extensions schema
DROP EXTENSION IF EXISTS vector;
CREATE EXTENSION IF NOT EXISTS vector SCHEMA extensions;

-- Step 3: Recreate the embedding column using the extension from new schema
ALTER TABLE public.knowledge_documents ADD COLUMN embedding extensions.vector(1536);