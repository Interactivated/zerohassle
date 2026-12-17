-- Create update_updated_at_column function if it doesn't exist
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Create widget_user_permissions table to store what actions assigned users can perform
CREATE TABLE public.widget_user_permissions (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    widget_id UUID NOT NULL REFERENCES public.widget_configurations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    can_view_chat_logs BOOLEAN NOT NULL DEFAULT true,
    can_join_live_chat BOOLEAN NOT NULL DEFAULT true,
    can_view_tickets BOOLEAN NOT NULL DEFAULT true,
    can_manage_tickets BOOLEAN NOT NULL DEFAULT false,
    can_view_analytics BOOLEAN NOT NULL DEFAULT false,
    can_edit_widget_settings BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    UNIQUE (widget_id, user_id)
);

-- Enable Row Level Security
ALTER TABLE public.widget_user_permissions ENABLE ROW LEVEL SECURITY;

-- Create policy for owners to manage permissions
CREATE POLICY "Widget owners can manage permissions"
ON public.widget_user_permissions
FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM public.widget_configurations wc
        WHERE wc.id = widget_id AND wc.owner_user_id = auth.uid()
    )
);

-- Create policy for users to view their own permissions
CREATE POLICY "Users can view their own permissions"
ON public.widget_user_permissions
FOR SELECT
USING (user_id = auth.uid());

-- Create policy for admins to manage all permissions
CREATE POLICY "Admins can manage all permissions"
ON public.widget_user_permissions
FOR ALL
USING (public.has_role(auth.uid(), 'admin'));

-- Create trigger for updating updated_at
CREATE TRIGGER update_widget_user_permissions_updated_at
BEFORE UPDATE ON public.widget_user_permissions
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Add a comment explaining the table purpose
COMMENT ON TABLE public.widget_user_permissions IS 'Stores granular permissions for users assigned to widgets';