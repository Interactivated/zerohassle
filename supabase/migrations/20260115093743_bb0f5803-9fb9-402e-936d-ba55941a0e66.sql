-- Add fields to track agent inactivity and when we offered to switch back to AI
ALTER TABLE public.support_sessions 
ADD COLUMN IF NOT EXISTS last_agent_message_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS inactivity_offer_sent_at TIMESTAMP WITH TIME ZONE;

-- Add configurable agent inactivity timeout (in hours) to widget configurations
ALTER TABLE public.widget_configurations
ADD COLUMN IF NOT EXISTS agent_inactivity_hours INTEGER DEFAULT 2;

COMMENT ON COLUMN public.support_sessions.last_agent_message_at IS 'Timestamp of the last message sent by a human agent in this session';
COMMENT ON COLUMN public.support_sessions.inactivity_offer_sent_at IS 'Timestamp when we last offered to switch back to AI due to agent inactivity';
COMMENT ON COLUMN public.widget_configurations.agent_inactivity_hours IS 'Hours of agent inactivity before offering to switch back to AI (default: 2)';