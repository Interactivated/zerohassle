# Security Policy

## Reporting a vulnerability

Please do not open a public issue for security problems.

- Use GitHub's "Report a vulnerability" (private security advisory) on this repository, or
- email **info@interactivated.me**.

Include what you found, how to reproduce it and what an attacker could do with it. We aim to acknowledge reports within 3 working days and to fix confirmed high-impact issues within 30 days. We will credit you if you want that. Please give us a reasonable time to fix the issue before publishing details, and do not access data that is not yours while testing.

Fixes are made on the `main` branch. There are no long-term support branches.

## What ZeroHassle is, in security terms

ZeroHassle is a multi-tenant support desk. One installation serves many customer websites ("widgets"). Each widget has an owner, optional support agents and assigned users, and many anonymous website visitors who chat through an embedded widget.

Data we hold: chat transcripts, support tickets, visitor email addresses, knowledge base content, account data of owners and agents, and (optionally) a customer's own AI provider key.

## Who we defend against

| Actor | What they have | What they must not be able to do |
| --- | --- | --- |
| Anonymous internet user | The public anon key and all client code (both are public by design) | Read or change any tenant's data, run scheduled jobs, send email or push notifications, burn AI credits without limit |
| Website visitor | A signed visitor session for their own chats | Read or write another visitor's conversation, speak as the assistant or an agent |
| Signed-in owner, agent or assigned user | A valid account | Reach widgets they do not belong to |
| A hostile page embedding the widget | The widget script | Use a widget on a domain its owner has not authorised |

Out of scope: a compromised service role key or database, a compromised owner account, and denial of service at the network level.

## How the system is protected

**Row-level security.** Every table has RLS enabled. Policies grant access by signed-in identity (`auth.uid()`), widget ownership, agent or assignment rows, and the admin role. No policy trusts a request header: visitors have no direct table access at all.

**Roles.** Admin rights live in a separate `user_roles` table and are checked on the server, never from client-side state.

**Visitor sessions.** The server creates the visitor session ID and signs it with HMAC-SHA256 (`VISITOR_SESSION_SECRET`). The widget stores the token and sends it as `x-visitor-session-token`. Every visitor-facing function verifies the signature and checks that the session owns the conversation before it reads or writes anything. The plain `x-visitor-session-id` header is never trusted. Visitors can only create messages with the visitor role.

**Edge functions that use the service role.** These bypass RLS, so each one checks its caller in code: a signed-in user with access to the widget, the visitor who owns the conversation, another edge function (service role key or `INTERNAL_SERVICE_SECRET`), or the scheduler.

**Tickets and email.** Functions that send email in a tenant's name (ticket replies, ticket notifications) only accept the widget's own team, the ticket's own visitor, or another edge function. Agent emails go to the ticket's visitor address only, and text taken from a request is HTML-escaped before it is placed in an email.

**File uploads.** Browsers have no write access to the attachment bucket. `widget-upload-attachment` checks the caller's access to the conversation or ticket, limits size (10 MB) and file type, and stores the file itself.

**Scheduled jobs.** Cron-triggered functions require `CRON_SECRET`, compared in constant time. The gateway's JWT check alone is not relied on, because it accepts the public anon key.

**Domain allowlist.** A widget only loads its configuration on domains its owner has authorised.

**Input handling.** Request bodies are validated; domains used in database filters must be plain hostnames; visitor text is sanitised before it is stored or sent to a model; password reset links may only redirect to allow-listed origins.

**Rate limiting.** Sensitive endpoints (one-time codes, password reset, chat, session signing, human-support requests, ticket creation, ticket email, uploads) are limited per target mailbox, per visitor session or conversation, and per network address. The address is taken from proxy headers the caller cannot set. Limits are kept in memory per function instance, so they slow abuse down rather than stop a distributed attacker. Ticket creation is also counted against the tickets already saved (per visitor session, per recipient mailbox and per widget), which holds across instances.

**Secrets.** Only publishable keys are in the repository and the browser. Private keys are function secrets. One-time codes use the cryptographic random source.

**Payments.** Stripe is used through Checkout, the customer portal and server-side API calls with the secret key. There is no webhook endpoint in this repository; if you add one, verify the signature with `stripe.webhooks.constructEvent` before reading the payload.

## Known limitations

- Rate limits are per function instance and reset on cold start.
- Widgets released before server-side session minting send their own session ID. For compatibility such an ID is still signed, but only if it has the expected format and has never been used by any conversation or ticket. The live-update WebSocket likewise accepts a subscription without a session token from such widgets (a token that is sent is always verified). Set `LEGACY_WIDGET_COMPAT=false` once all embedded widgets are up to date to switch both off.
- A visitor who proves ownership of a ticket's email address with a one-time code can read and reply to that ticket for 30 minutes from any browser; the code check is tied to the email address and widget, not to one browser session.
- A customer's own AI provider key is stored in the database so the chat function can use it. Restrict database access accordingly.
- The AI assistant can be misled by content in a knowledge base (prompt injection). It has no tools that reveal other tenants' data, and lead-capture tools require the visitor's explicit consent.

## For operators

1. Set `VISITOR_SESSION_SECRET` and `CRON_SECRET` (see `.env.example` and the README).
2. Send `x-cron-secret` from every scheduled job.
3. Keep "Leaked password protection" on and email confirmation enabled in Auth settings.
4. Rotate a secret by setting a new value; rotating `VISITOR_SESSION_SECRET` signs all visitors out of their chat history.
