# ZeroHassle

ZeroHassle is an AI support desk. This repository contains the signed-in app, the embeddable chat widget, and the Supabase schema and edge functions.

The public marketing site is not part of this snapshot. When you are signed out, `/` is the login page. When you are signed in, `/` redirects to `/widget`.

The same code runs in three ways:

- A hosted account at [zerohassle.ai](https://zerohassle.ai), with no install.
- [Lovable Cloud](#option-1-run-on-lovable-cloud), which provisions the database, auth, storage, and edge functions for this Vite app.
- [Your own Supabase project and static host](#option-2-self-hosted).

## Managed hosting

If you do not want to host or configure the stack, sign up for the hosted version at [https://zerohassle.ai](https://zerohassle.ai), or email [hello@zerohassle.ai](mailto:hello@zerohassle.ai).

## How the two install options differ

The frontend is a Vite app. `src/integrations/supabase/client.ts` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The schema is the SQL in `supabase/migrations`. Server code is the Deno functions in `supabase/functions`. `supabase/config.toml` sets `verify_jwt` per function. `drizzle/schema.ts` is intentionally blank and is not the schema the app uses.

On Lovable Cloud, Lovable creates that backend, writes the two `VITE_` values into the project `.env`, and injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `LOVABLE_API_KEY` into the functions. `src/integrations/supabase/previewAuthStorage.ts` keeps the login session shared across Lovable preview frames. You still add the other secrets yourself.

On a self-hosted install, you create the Supabase project, push the migrations, deploy the functions, and set the secrets yourself. Supabase injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. It does not inject `LOVABLE_API_KEY`. Chat replies need `GEMINI_API_KEY` and `VISITOR_SESSION_SECRET`. `ai-chat` calls Gemini when `GEMINI_API_KEY` is set, and the Lovable gateway when only `LOVABLE_API_KEY` is set. It returns `No chat model configured` only when neither secret is set and the widget has no custom AI API key. Lovable Cloud injects `LOVABLE_API_KEY` and does not show that value.

## Option 1: run on Lovable Cloud

### 1. Bring the repository into Lovable

Git sync cannot attach a Lovable project to a GitHub repository that already exists. The first connection creates a new repository. Use remix or a ZIP upload.

**Remix**, when you already have a Lovable project for this app:

1. Open the project menu in the editor, Project settings, or the dashboard card, and select Remix. You can also open a remix link and select Remix project.
2. The copy gets its own backend. Lovable copies the database structure and deploys the edge functions in that backend. It does not copy rows, users, or secret values.
3. Lovable generates a new `LOVABLE_API_KEY` in the copy. Enter the other secret values again under More, then Secrets. Names of secrets you added yourself are listed there without values.

**Upload from GitHub**, when you are starting from this repository:

1. On the GitHub repository page, choose Code, then Download ZIP. The GitHub archive does not include `node_modules`.
2. On the Lovable dashboard, click the + button in the prompt input and select Import project to Lovable.
3. Under Everything else, select Upload code. Upload the ZIP and click Start import.
4. Lovable's importer rebuilds many uploads as a new app. This repository is already a Vite app with `supabase/migrations` and `supabase/functions`. After the project opens, tell Lovable in the project chat to keep those directories, enable the built-in backend, apply the SQL files in `supabase/migrations` in filename order, and deploy every function in `supabase/functions`.

Do that from the main version of the project. Lovable cannot enable the backend from inside a draft. Putting the files in the repository is not enough: Lovable does not run a migration or deploy a function just because a commit contains it.

### 2. Enable Lovable Cloud

If the remix or import already enabled the backend, skip this step.

Otherwise open More, then Database, and enable the database, or ask in the project chat. Enabling the database also turns on auth and storage. If your workspace asks first, the chat shows an Enable cloud services card. Select Enable services.

The project region is chosen at this point and cannot be changed later.

### 3. Apply migrations and deploy edge functions

Ask Lovable in the project chat to do both of the following, in the main version of the project:

1. Run every file in `supabase/migrations` in filename order. You can instead paste that SQL into the SQL editor under More, then Database.
2. Deploy every function directory under `supabase/functions`. `_shared` is imported by the other functions and is not a function of its own. Confirm the functions under More, then Database, then Manage, then Edge functions.

`supabase/config.toml` sets `verify_jwt = false` for functions the widget calls with the anon key, including `get-widget-config`, `sign-visitor-session`, `widget-get-messages`, `widget-send-message`, and `widget-websocket`. Those flags have to stay off or the widget cannot call them.

The `[[cron.jobs]]` entries in `supabase/config.toml` (Google Drive sync, trial expiration, daily recap, data retention, deletion reminders, Gemini cache refresh, renewal reminders) are not applied by copying the file. On Lovable, scheduled work is under More, then Database, then Manage, then Jobs. Ask Lovable to create those jobs if you want them.

### 4. Set secrets

Open More, then Secrets. Values are write-only.

Lovable fills these in. Their names start with `SUPABASE_` or `LOVABLE_`, and the Secrets screen will not let you create or overwrite them:

| Name | What reads it |
| --- | --- |
| `SUPABASE_URL` | Almost every function |
| `SUPABASE_ANON_KEY` | Functions that check the caller JWT, and `get-widget-config` (returned to the widget as `supabaseKey`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Almost every function |
| `LOVABLE_API_KEY` | `ai-chat` when `GEMINI_API_KEY` is not set. Also required by `agent-ai-analysis`, `agent-suggest-reply`, and `chat-analytics`. `sync-gemini-cache` uses it unless the widget has its own Google key. `send-strategist-recap` skips AI extraction without it. `generateChunkSummary` in `_shared/chunking.ts` returns null without it, and `ai-chat` does not call that function. |

Lovable also injects `SUPABASE_DB_URL`. No function in this repository reads it.

Add these yourself for chat and for the Google button. Email and password login does not need them.

| Name | Why |
| --- | --- |
| `VISITOR_SESSION_SECRET` | `sign-visitor-session` returns 500 without it. `create-conversation` returns 403 without a token signed by this secret, so a chat cannot start. Use a long random string. |
| `GEMINI_API_KEY` | Direct Gemini replies (`gemini-2.5-flash`) and knowledge-base embeddings in `_shared/embeddings.ts`. On Lovable Cloud, chat still answers through the injected `LOVABLE_API_KEY` when this secret is absent. Set it when you want replies and embeddings to call Gemini. |
| `GOOGLE_CLIENT_ID` | `get-google-client-id` returns this to the login page for the Google Identity Services button. Same client id as in the Google provider below. Do not store the client secret here. |

Do not add `VITE_` names as secrets. Lovable rejects them. After Cloud is enabled, confirm the project `.env` contains `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Those are the only frontend variables `src/` reads. `VITE_SUPABASE_PROJECT_ID` is listed in `.env.example` and is not read by the app. Do not put the service role key in `.env`.

This GitHub repository ignores `.env` so keys stay out of the snapshot. Inside the Lovable project, leave the two public `VITE_` lines in `.env` so the preview can build.

Optional secrets are the same list as in [option 2](#5-edge-function-secrets). Add one only for the feature you are turning on.

### 5. Configure Google sign-in

This login page does not use Lovable's managed Google client. `src/components/GoogleOneTapButton.tsx` asks `get-google-client-id` for `GOOGLE_CLIENT_ID`, then loads Google Identity Services. If that secret is missing, the button falls back to `supabase.auth.signInWithOAuth({ provider: "google" })` and returns the browser to `/auth`. Both paths use Supabase Auth on the Cloud project.

1. Copy the project ref from `VITE_SUPABASE_URL`. It looks like `https://YOUR_PROJECT_REF.supabase.co`.
2. In Google Cloud Console, create an OAuth client of type Web application.
3. Under Authorized JavaScript origins, add the Lovable preview origin and the published origin (the `lovable.app` host, and a custom domain if you have one).
4. Under Authorized redirect URIs, add `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`. That is the Supabase Auth callback. It is not `https://oauth.lovable.app/callback`.
5. Enable the Google provider for this Cloud project and paste the client id and the client secret. The client secret stays in the Auth provider settings.
6. Under More, then Users, then Settings, then Advanced, add the preview origin and the published origin to Redirect URLs, and set Site URL to the origin people should land on. The app sends users back to `${window.location.origin}/auth`.
7. Add the secret `GOOGLE_CLIENT_ID` with that same client id.

### 6. Point the widget loader at this project and build the bundles

`public/chat-widget-loader.js` calls `https://your-project-ref.supabase.co` in three places: the `get-widget-config` URL, the `preconnect` href, and the `dns-prefetch` href. Replace all three with the Cloud project's Supabase URL.

`public/canary` and `public/live` ship without bundles. From a checkout that has the same `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env` (the widget build inlines them):

```sh
./build-widget.sh
WIDGET_VERSION=stable ./build-widget.sh
```

The first command writes the canary bundle to `public/canary`. The second writes the stable bundle to `public/live`. Filenames come from `WIDGET_VERSION_CANARY` and `WIDGET_VERSION_LIVE`. Those values must match `WIDGET_ASSET_VERSION_CANARY` and `WIDGET_ASSET_VERSION_LIVE` in `public/chat-widget-loader.js`.

`get-widget-config` returns `supabaseUrl` and `supabaseKey` to the loader. The loader host still has to be your project, or the config request never arrives.

### 7. Check that it works

1. Open the Lovable preview. Signed out, `/` shows the login page, including the Google button.
2. Create an account with email and password. Supabase sends the confirmation mail when Confirm email is on. The welcome mail from `send-welcome-email` needs `RESEND_API_KEY` and is not required to sign in.
3. After sign-in, `/` redirects to `/widget`.
4. Send a chat message. A reply means `GEMINI_API_KEY`, `LOVABLE_API_KEY`, or a widget custom AI key is set. On Cloud, `LOVABLE_API_KEY` is already injected. `No chat model configured` means none of those is set. A 403 from `create-conversation` means `VISITOR_SESSION_SECRET` is missing or the visitor token was not signed.

## Option 2: self-hosted

### 1. Prerequisites

- Node.js 20 or newer, and npm
- A Supabase account and the [Supabase CLI](https://supabase.com/docs/guides/cli)
- A static host for the Vite build (`npm run build` writes `dist/`)

### 2. Clone and install

```sh
git clone https://github.com/Interactivated/zerohassle.git
cd zerohassle
npm install
```

### 3. Create the Supabase project and deploy the backend

1. Create a project in the Supabase dashboard and copy its project ref.
2. Set `project_id` in `supabase/config.toml` to that ref. The file currently says `your-project-ref`.
3. Log in, link, push the migrations, and deploy the functions:

```sh
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy
```

`supabase db push` applies `supabase/migrations`. `supabase functions deploy` deploys every function and reads `verify_jwt` from `supabase/config.toml`. Leave `verify_jwt = false` on `get-widget-config`, `sign-visitor-session`, `widget-get-messages`, `widget-send-message`, and `widget-websocket`.

`supabase db push` does not schedule the `[[cron.jobs]]` entries in `supabase/config.toml`. Call those functions from your own scheduler if you want the jobs.

### 4. Configure `.env`

```sh
cp .env.example .env
```

Set:

- `VITE_SUPABASE_PROJECT_ID` to the project ref. `.env.example` includes it. No file under `src/` reads it.
- `VITE_SUPABASE_URL`, for example `https://YOUR_PROJECT_REF.supabase.co`. This is what `src/integrations/supabase/client.ts` uses.
- `VITE_SUPABASE_PUBLISHABLE_KEY`, the anon public key from Project Settings, then API.

`.env` is gitignored. Do not commit it. Do not put the service role key in it.

### 5. Edge function secrets

Supabase injects these into every function. Do not set them with `supabase secrets set`:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

#### Required for chat

A visitor chat cannot create a conversation without `VISITOR_SESSION_SECRET`. Replies need `GEMINI_API_KEY`. A widget custom AI key, or `LOVABLE_API_KEY` with no Gemini key, also satisfies `ai-chat`, but a self-hosted install does not receive `LOVABLE_API_KEY`.

```sh
supabase secrets set \
  GEMINI_API_KEY="your-gemini-api-key" \
  VISITOR_SESSION_SECRET="$(openssl rand -hex 32)"
```

| Name | What fails without it |
| --- | --- |
| `GEMINI_API_KEY` | Self-hosted replies. `ai-chat` calls `gemini-2.5-flash` on the Gemini API. Embeddings in `_shared/embeddings.ts` log `GEMINI_API_KEY not set` and return null, so knowledge-base vector search does nothing. Also read by `test-gemini-key`. |
| `VISITOR_SESSION_SECRET` | `sign-visitor-session` returns 500. `create-conversation` returns 403. Also checked by `widget-get-conversations`, `create-support-ticket`, `get-ticket-detail`, and `get-signed-attachment-url`. Any long random string. Not provided by Supabase. |

`ai-chat` returns `No chat model configured` when `GEMINI_API_KEY`, `LOVABLE_API_KEY`, and the widget custom AI key are all missing. If the widget has custom AI turned on but no key stored, it still returns `Custom AI enabled but no API key provided`.

Email and password login uses Supabase Auth from the browser and does not need a function secret. Sign-up sets `emailRedirectTo` to `${window.location.origin}/auth`. In Authentication, then URL configuration, set Site URL to your app origin and add `http://localhost:8080/auth` and your deployed `/auth` URL to the redirect allow list. Confirmation mail, when enabled, is Supabase's own mail.

#### Optional, per feature

| Secret | Functions that read it | Feature |
| --- | --- | --- |
| `LOVABLE_API_KEY` | `ai-chat` (only when `GEMINI_API_KEY` is unset and the widget has no custom key), `agent-ai-analysis`, `agent-suggest-reply`, `chat-analytics`, `sync-gemini-cache`, `send-strategist-recap`, `generateChunkSummary` in `_shared/chunking.ts` | Lovable AI gateway at `https://ai.gateway.lovable.dev`. Lovable Cloud injects this and does not show the value. It is not a workspace API key. These functions do not fall back to `GEMINI_API_KEY`: `agent-ai-analysis` and `agent-suggest-reply` throw, `chat-analytics` returns 500, `sync-gemini-cache` returns 400 unless the widget has its own Google key, and `send-strategist-recap` sends the email without the AI brief. `generateChunkSummary` returns null. `ai-chat` does not call it. |
| `GOOGLE_CLIENT_ID` | `get-google-client-id` | Google Identity Services button. See [Google sign-in](#6-configure-google-sign-in). The OAuth fallback still works without this secret once the Google provider is enabled. |
| `RESEND_API_KEY` | `send-password-reset`, `send-welcome-email`, `send-ticket-email`, `send-ticket-message`, `send-ticket-notification`, `send-ticket-otp`, `send-chat-summary`, `send-contact-email`, `send-daily-recap`, `send-agent-invitation`, `send-renewal-reminder`, `send-strategist-recap`, `assign-ticket`, `request-human-support`, `join-support-session`, `check-trial-expiration`, `create-support-ticket`, `delete-user-data` | Outbound email, including the forgot-password form. Those functions send from placeholder addresses such as `noreply@example.com` and `ops@example.com`. Replace them with an address on a domain you have verified in Resend, or Resend rejects the message. |
| `STRIPE_SECRET_KEY` | `create-checkout`, `check-subscription`, `change-subscription-plan`, `customer-portal`, `update-subscription-billing`, `send-renewal-reminder` | Billing. `health-check` also probes this key when it is set. See [Stripe](#8-optional-stripe-billing). |
| `FIRECRAWL_API_KEY` | `crawl-website` | Website crawl into the knowledge base. |
| `GOOGLE_DRIVE_API_KEY` | `sync-google-drive` | Google Drive sync. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `get-vapid-public-key` (public key), `send-push-notification` (both) | Web push. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_WHATSAPP_NUMBER` | `send-twilio-notification` | SMS and WhatsApp. |
| `INTERNAL_SERVICE_SECRET` | `notify-agents-twilio`, `send-twilio-notification` (reject the call when it is missing), `request-human-support` (sends it as `x-internal-secret`), `reindex-training-csv` | Calls between functions. Twilio notifications do not run without it. |
| `GITHUB_PAT`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME` | `promote-widget-to-stable` | Promoting the widget from inside the app. All three must be set. |
| `OPENAI_API_KEY` | `health-check` | Health-check probe only. It is not the chat key. A widget on a custom model reads `custom_ai_api_key` from its row, or `Deno.env.get(custom_ai_api_key_name)` when that column names a secret. |

Example for email and the Google button:

```sh
supabase secrets set \
  RESEND_API_KEY="re_..." \
  GOOGLE_CLIENT_ID="your-google-client-id.apps.googleusercontent.com"
```

### 6. Configure Google sign-in

No Google client id is stored in this repository.

1. In Google Cloud Console, create an OAuth client of type Web application.
2. Under Authorized JavaScript origins, add `http://localhost:8080` and your deployed origin.
3. Under Authorized redirect URIs, add `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
4. In Supabase Authentication, enable the Google provider. Paste the same client id and the client secret.
5. In Authentication, then URL configuration, set Site URL to your app origin. Add `http://localhost:8080/auth` and `https://YOUR_APP_ORIGIN/auth` to the redirect allow list. The button returns the browser to `/auth`.
6. Set the function secret `GOOGLE_CLIENT_ID` to that same client id. Leave the client secret in Supabase Auth only. Do not put it in `.env`.

If `GOOGLE_CLIENT_ID` is unset, the button uses `signInWithOAuth` instead of Identity Services. That fallback still needs the Google provider from step 4.

### 7. Build the embeddable chat widget

In `public/chat-widget-loader.js`, replace `https://your-project-ref.supabase.co` in all three places (the `get-widget-config` URL, the `preconnect` href, and the `dns-prefetch` href).

Create `.env` first. `./build-widget.sh` runs `npm run build`, and the widget bundle inlines `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

```sh
./build-widget.sh
WIDGET_VERSION=stable ./build-widget.sh
```

`./build-widget.sh` defaults to canary and writes `public/canary/zerohassle-chat-widget.<version>.js`. `WIDGET_VERSION=stable` writes `public/live/`. The version string comes from `WIDGET_VERSION_CANARY` or `WIDGET_VERSION_LIVE`. It must match `WIDGET_ASSET_VERSION_CANARY` and `WIDGET_ASSET_VERSION_LIVE` in the loader.

Embed the loader from the site that serves it:

```html
<script src="https://YOUR_APP_ORIGIN/chat-widget-loader.js" data-zerohassle-widget async></script>
```

`public/demo.html` loads `/chat-widget-loader.js`. The loader asks `get-widget-config` for the current hostname, so that hostname needs a row in `widget_configurations`.

### 8. Optional: Stripe billing

Checkout is off until you replace the placeholder price ids and set `STRIPE_SECRET_KEY`.

The app sends these placeholder ids today. They are not real Stripe prices:

- `src/lib/pricing.ts`: `price_PRO_MONTHLY`, `price_PRO_ANNUAL`, `price_PLUS_MONTHLY`, `price_PLUS_ANNUAL`, and the `LEGACY_STRIPE_PRICE_IDS` values
- `src/components/TrialBanner.tsx`: `price_PRO_MONTHLY_TRIAL`
- `supabase/functions/check-subscription/index.ts` and `supabase/functions/change-subscription-plan/index.ts`: the same `price_PRO_*` and `price_PLUS_*` placeholders, including the legacy ones
- `supabase/functions/create-checkout/index.ts`: a different set, `price_PRO_MONTHLY_ALT`, `price_PRO_ANNUAL_ALT`, `price_PRO_ANNUAL_ALT2`, `price_PLUS_MONTHLY`, `price_PLUS_MONTHLY_ALT`, `price_PLUS_MONTHLY_ALT2`, `price_PLUS_ANNUAL_ALT`, `price_PLUS_ANNUAL_ALT2`
- `supabase/functions/admin-test-actions/index.ts`: the `_ALT` ids, used by the test-mode action

Create the prices in your Stripe account, put the same ids in `src/lib/pricing.ts` and in those functions, then:

```sh
supabase secrets set STRIPE_SECRET_KEY="sk_live_..."
supabase functions deploy create-checkout check-subscription change-subscription-plan customer-portal update-subscription-billing
```

`create-checkout` sends Stripe the `priceId` from the browser. The plan maps above have to contain that id or the function cannot tell Pro from Plus.

### 9. Local development, tests, and production

Local dev server, port 8080 (`vite.config.ts`):

```sh
npm run dev
```

Open `http://localhost:8080`. Signed out, you get the login page. After sign-in, you land on `/widget`.

Tests:

```sh
npm test
```

That runs `vitest run` (`vitest.config.ts`, files matching `src/**/*.{test,spec}.{ts,tsx}`).

Production build:

```sh
npm run build
```

Serve the `dist/` directory. `src/App.tsx` uses `BrowserRouter`, so the host must return `index.html` for client routes such as `/auth`, `/widget`, and `/support-dashboard`. This repository does not include a rewrite file. `public/_headers` only sets cache headers for the widget loader.

- Netlify or Cloudflare Pages: a `_redirects` file with `/*    /index.html   200`
- nginx: `try_files $uri $uri/ /index.html;`

`npm run preview` serves `dist/` with that fallback on the Vite preview server.

## License

This project is licensed under the MIT License. Copyright (c) 2026 Interactivated Solutions. See [LICENSE](./LICENSE).
