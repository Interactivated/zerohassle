UPDATE public.widget_configurations
SET quick_help_tiles = '[
  {"id": "ai-assistant", "label": "Talk with AI assistant", "order": 0, "prompt": "Hello! I would like to chat with the AI assistant.", "enabled": false},
  {"id": "create-ticket", "label": "Create a ticket", "order": 1, "prompt": "I would like to create a support ticket for my issue.", "enabled": false},
  {"id": "fetch-history", "label": "Fetch my tickets & chat history", "order": 2, "prompt": "Can you help me find my previous tickets and chat history?", "enabled": false},
  {"id": "support-hours", "label": "Human support working hours", "order": 3, "prompt": "What are the human support working hours? I would like to know when agents are available.", "enabled": false},
  {"id": "pricing", "label": "Pricing", "order": 4, "prompt": "Can you tell me about the pricing options?", "enabled": false},
  {"id": "troubleshooting", "label": "Troubleshooting help", "order": 5, "prompt": "I need help troubleshooting an issue.", "enabled": false},
  {"id": "product-search", "label": "Product search", "order": 6, "prompt": "I am looking for a specific product. Can you help me search?", "enabled": false},
  {"id": "curious-what-done", "label": "Curious about what we''ve done?", "order": 7, "prompt": "I''m curious about what Interactivated has done. Can you share some examples of your work and projects?", "enabled": true},
  {"id": "got-an-idea", "label": "Got an idea?", "order": 8, "prompt": "I have an idea I''d like to discuss. Can you help me explore how Interactivated could bring it to life?", "enabled": true},
  {"id": "talk-to-roy", "label": "Need to talk to Roy?", "order": 9, "prompt": "I''d like to get in touch with Roy. How can we set up a conversation?", "enabled": true}
]'::jsonb,
updated_at = now()
WHERE id = '00000000-0000-4000-8000-000000000001';