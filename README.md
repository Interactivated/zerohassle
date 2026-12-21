# ZeroHassle

AI support desk for websites and shops: an embeddable chat widget backed by a knowledge base, live chat with human agents, a ticketing system and a central admin dashboard for many sites.

Licensed under the [MIT License](./LICENSE). Security policy and threat model: [SECURITY.md](./SECURITY.md).

## Stack

- React 18, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui
- Supabase: Postgres with row-level security, Auth, Storage, Realtime
- Supabase Edge Functions (Deno) in `supabase/functions`
- Embeddable widget bundle built from `src/widget-entry.tsx` (see [BUILD_WIDGET.md](./BUILD_WIDGET.md))

## Getting started

```sh
git clone <YOUR_GIT_URL>
cd <YOUR_PROJECT_NAME>
cp .env.example .env   # fill in your Supabase project values
bun install            # or: npm install
bun run dev            # http://localhost:8080
```

## Scripts

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the development server |
| `bun run typecheck` | Strict TypeScript check of `src/` |
| `bun run lint` | ESLint over the whole repository |
| `bun run test` | Unit tests (Vitest) |
| `bun run test:functions` | Edge function tests (requires [Deno](https://deno.com)) |
| `bun run build` | Production build |

CI (`.github/workflows/ci-tests.yml`) runs all of the above on every push and pull request and fails on any error.

## Configuration

All settings are listed with comments in [`.env.example`](./.env.example). Values with a `VITE_` prefix are public and end up in the browser; everything else is an edge function secret and must be stored as such (`supabase secrets set NAME=value`, or Project Settings → Secrets on Lovable Cloud).

Secrets you must create yourself:

| Secret | Purpose |
| --- | --- |
| `VISITOR_SESSION_SECRET` | Signs the visitor session tokens used by the chat widget |
| `CRON_SECRET` | Authenticates scheduled jobs (see below) |
| `INTERNAL_SERVICE_SECRET` | Optional shared secret for function-to-function calls |

Generate each one with `openssl rand -hex 32`.

Email addresses you must set (the built-in values are `example.com` placeholders that cannot deliver mail):

| Secret | Purpose |
| --- | --- |
| `DEFAULT_FROM_EMAIL` | Sender for contact form, chat summary and support request emails, on a domain verified with your email provider |
| `SUPPORT_EMAIL` | Receives leads, chat summaries and human-support requests when a widget has no recipient of its own |
| `CONTACT_EMAIL` | Receives the site contact form and internal alerts (`CONTACT_RECIPIENT_EMAIL` overrides it) |

A widget's own lead recipient, admin email and sender always take precedence over these.

### Scheduled jobs and `CRON_SECRET`

These functions run on a schedule and refuse every call that does not carry the shared secret (or an administrator's session when started by hand from the dashboard):

- `send-renewal-reminder`
- `enforce-data-retention`
- `refresh-gemini-caches`
- `send-daily-recap`
- `regenerate-embeddings`
- `delete-user-data` with `{"action": "send-reminders"}`
- `check-trial-expiration`
- `sync-google-drive`

The secret is compared in constant time. An empty value, a missing header or the public anon key is never accepted, and a `CRON_SECRET` shorter than 16 characters counts as not configured.

Setup:

1. Create the secret: `supabase secrets set CRON_SECRET=$(openssl rand -hex 32)`.
2. Store the same value where the scheduler can read it, for example in Vault:
   `select vault.create_secret('<the value>', 'cron_secret');`
3. Make every scheduled call send it as the `x-cron-secret` header:

```sql
select cron.schedule(
  'enforce-data-retention-daily',
  '0 3 * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT.supabase.co/functions/v1/enforce-data-retention',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```

The schedules themselves are listed in `supabase/config.toml`.

## Widget

- [Widget Deployment Guide](docs/WIDGET_DEPLOYMENT.md): staged canary → stable flow for the chat widget
- [Widget Integration Guide](docs/widget-integration.md): how to embed the widget on a site
- [Tenant configuration](docs/TENANT_CONFIG.md)

Visitors are identified by a session that the server creates and signs (`sign-visitor-session`). The widget sends the signed token with every call; the functions verify it before touching a conversation. Visitors never read or write tables directly.

## Database migrations

Schema history lives in `supabase/migrations`. Migrations created through Lovable are recorded in `drizzle/migrations` and applied by the platform; `drizzle/schema.ts` is an intentionally empty placeholder that the migration tooling requires.

**Self-hosting with `supabase db push`:** that command only applies the files in `supabase/migrations`. The newer migrations in `drizzle/migrations` are plain SQL and must be applied as well, in order, after `db push`:

```sh
for f in drizzle/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
```

Do not skip `0002_remove_unsigned_visitor_header_policies.sql`: it removes the row-level security policies that trusted the unsigned `x-visitor-session-id` header. Without it, anyone with the public anon key can read a visitor's chat by sending that header. It is safe to run more than once.

## License

[MIT](./LICENSE)
