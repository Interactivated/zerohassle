-- Create a junction table for user-widget assignments (many-to-many)
CREATE TABLE public.user_widget_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  widget_id uuid NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
  assigned_at timestamp with time zone NOT NULL DEFAULT now(),
  assigned_by uuid,
  UNIQUE(user_id, widget_id)
);

-- Enable RLS
ALTER TABLE public.user_widget_assignments ENABLE ROW LEVEL SECURITY;

-- RLS policies for user_widget_assignments
CREATE POLICY "Admins can view all assignments"
ON public.user_widget_assignments
FOR SELECT
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert assignments"
ON public.user_widget_assignments
FOR INSERT
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update assignments"
ON public.user_widget_assignments
FOR UPDATE
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete assignments"
ON public.user_widget_assignments
FOR DELETE
USING (has_role(auth.uid(), 'admin'::app_role));

-- Widget owners can view assignments for their widgets
CREATE POLICY "Widget owners can view assignments"
ON public.user_widget_assignments
FOR SELECT
USING (
  widget_id IN (
    SELECT id FROM public.widget_configurations
    WHERE owner_user_id = auth.uid()
  )
);

-- Users can view their own assignments
CREATE POLICY "Users can view own assignments"
ON public.user_widget_assignments
FOR SELECT
USING (user_id = auth.uid());

-- Create function to check if user is assigned to widget
CREATE OR REPLACE FUNCTION public.user_is_assigned_to_widget(_user_id uuid, _widget_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_widget_assignments
    WHERE user_id = _user_id
      AND widget_id = _widget_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.widget_configurations
    WHERE id = _widget_id
      AND owner_user_id = _user_id
  )
$$;