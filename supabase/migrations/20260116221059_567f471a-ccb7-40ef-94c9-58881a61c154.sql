-- Add user_email column to support_sessions for better identification
ALTER TABLE public.support_sessions 
ADD COLUMN IF NOT EXISTS user_email TEXT;

-- Add index for email lookups
CREATE INDEX IF NOT EXISTS idx_support_sessions_user_email ON public.support_sessions(user_email);

-- Comment for documentation
COMMENT ON COLUMN public.support_sessions.user_email IS 'Email address of the visitor who requested human support';