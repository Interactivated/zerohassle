# Roadmap

Open-source release cleanup: code, tests and docs are done in the draft. Waiting on the owner:

- [ ] Add the `CRON_SECRET` secret and make every cron job send it as `x-cron-secret` (daily recap, trial check, Google Drive sync, and the others listed in the README). Until then those jobs are refused.
- [ ] Add the `STRATEGIST_RECAP_TO` (and optionally `STRATEGIST_RECAP_FROM`) secret: the recap address is no longer in the code. Widgets with their own lead recipient are not affected.
- [ ] Promote widget `1.4.2-canary.2` to live right after the backend goes live. Older live copies cannot upload files, reply to tickets as a visitor without a one-time code, or use "email me this chat" once the backend is updated.
- [ ] Later: set `LEGACY_WIDGET_COMPAT=false` once every embedded widget runs 1.4.2 or newer.
