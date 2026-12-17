-- Add quick_help_tiles column to widget_configurations table
-- This stores the customizable tile configuration as JSONB
-- Each tile has: id, label, prompt, enabled, order
ALTER TABLE public.widget_configurations
ADD COLUMN quick_help_tiles JSONB DEFAULT '[
  {"id": "ai-assistant", "label": "Talk with AI assistant", "prompt": "Hello! I would like to chat with the AI assistant.", "enabled": true, "order": 0},
  {"id": "create-ticket", "label": "Create a ticket", "prompt": "I would like to create a support ticket for my issue.", "enabled": true, "order": 1},
  {"id": "fetch-history", "label": "Fetch my tickets & chat history", "prompt": "Can you help me find my previous tickets and chat history?", "enabled": true, "order": 2},
  {"id": "support-hours", "label": "Human support working hours", "prompt": "What are the human support working hours? I would like to know when agents are available.", "enabled": true, "order": 3},
  {"id": "pricing", "label": "Pricing", "prompt": "Can you tell me about the pricing options?", "enabled": true, "order": 4},
  {"id": "troubleshooting", "label": "Troubleshooting help", "prompt": "I need help troubleshooting an issue.", "enabled": true, "order": 5},
  {"id": "product-search", "label": "Product search", "prompt": "I am looking for a specific product. Can you help me search?", "enabled": true, "order": 6}
]'::jsonb;