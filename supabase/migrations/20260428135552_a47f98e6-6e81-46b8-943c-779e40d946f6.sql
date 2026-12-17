UPDATE public.widget_configurations
SET appointment_calendar_link = 'https://meetings.example.com/your-team/example-support',
    appointment_scheduling_enabled = true,
    updated_at = now()
WHERE id = '00000000-0000-4000-8000-000000000004';