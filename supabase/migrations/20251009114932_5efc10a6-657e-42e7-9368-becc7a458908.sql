-- Create widget_configurations table
CREATE TABLE public.widget_configurations (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  domain text NOT NULL UNIQUE,
  primary_color text NOT NULL DEFAULT '#F58220',
  position text NOT NULL DEFAULT 'bottom-right',
  greeting text,
  auto_open boolean NOT NULL DEFAULT false,
  open_delay integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.widget_configurations ENABLE ROW LEVEL SECURITY;

-- Allow anyone to read widget configurations (needed for public widget)
CREATE POLICY "Anyone can view widget configurations"
ON public.widget_configurations
FOR SELECT
USING (true);

-- Only authenticated users can manage configurations (for admin interface)
CREATE POLICY "Authenticated users can insert configurations"
ON public.widget_configurations
FOR INSERT
WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can update configurations"
ON public.widget_configurations
FOR UPDATE
USING (auth.uid() IS NOT NULL);

CREATE POLICY "Authenticated users can delete configurations"
ON public.widget_configurations
FOR DELETE
USING (auth.uid() IS NOT NULL);

-- Create function to update timestamps
CREATE OR REPLACE FUNCTION public.update_widget_config_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Create trigger for automatic timestamp updates
CREATE TRIGGER update_widget_configurations_updated_at
BEFORE UPDATE ON public.widget_configurations
FOR EACH ROW
EXECUTE FUNCTION public.update_widget_config_updated_at();

-- Insert default configuration
INSERT INTO public.widget_configurations (domain, primary_color, position, greeting, auto_open, enabled)
VALUES ('default', '#F58220', 'bottom-right', 'Hi! How can we help you today?', false, true);