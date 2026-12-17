-- Add support inactivity timeout to widget configurations
ALTER TABLE widget_configurations 
ADD COLUMN support_inactivity_timeout integer NOT NULL DEFAULT 60;