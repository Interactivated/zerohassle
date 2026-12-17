ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS crawl_exclude_paths text[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.widget_configurations.crawl_exclude_paths IS
  'Case-insensitive substring patterns matched against the URL path. Any matching URL is skipped during website crawl/sync. Example: {"/auth/login","/auth/forgot-password"}';

UPDATE public.widget_configurations
SET crawl_exclude_paths = ARRAY[
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/auth/forgotten-password'
]
WHERE id = '0806adff-47ef-4582-bf67-12ecbf6f9e65';

UPDATE public.widget_configurations
SET ai_specialization = 'Support assistant for example-previewforyoursoul. Tone is warm and steady, never gushing or sentimental. Answers come strictly from the knowledge base, using the same phrasing the knowledge base uses. Never invents account, login, password or recovery procedures — the site uses passwordless magic-link login only.'
WHERE id = '0806adff-47ef-4582-bf67-12ecbf6f9e65';