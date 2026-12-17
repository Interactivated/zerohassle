# Per-tenant configuration (widget_configurations)

| Column | Purpose | When null |
|---|---|---|
| support_timezone + support_schedule | Structured weekly hours (`{"mon":[{"open":"13:00","close":"18:00"}],...}`), DST-correct | Legacy `support_hours` text is used as-is (or nothing) |
| schedule_label | How the AI names the hours ("Openingstijden winkel en telefoon") | "<brand> opening hours" |
| human_handoff_enabled (default true) | false → never offer a live employee; 👤/talk-to-human UI hidden, "send a message to support" shown | — |
| lead_recipient_email | Recipient for leads, tickets, support notifications, chat summaries, strategist recap | Function's legacy recipient |
| brand_name | Display name in prompts and emails | ai_name / domain |
| privacy_url, terms_url, consent_text | Consent notice (`{privacy_url}`, `{brand}` placeholders) | Link omitted for white-label tenants |
| white_label (default true) | Never mention ZeroHassle anywhere visitor-facing | — |
| email_from_name / email_from_address / email_reply_to | Visitor email sender. From address must be on a domain verified in Resend | Brand name on the existing verified address; Reply-To = lead_recipient_email |

## Turn idempotency
The widget sends `clientMessageId` with each visitor message (stored on `chat_messages.client_message_id`). `ai-chat` tracks the turn in `chat_turns`; assistant replies carry `reply_to_client_message_id`. Failed turns record `error_code`/`error_message` and the widget shows a localised retry bubble that re-sends the same id.
