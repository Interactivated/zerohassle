# ZeroHassle

ZeroHassle is an AI support desk. This repository contains the signed-in app, the embeddable chat widget, and the Supabase schema and edge functions.

The public marketing site is not part of this snapshot. When you are signed out, `/` is the login page, including Google sign-in. When you are signed in, `/` opens the widget dashboard.

## Local setup

You need Node.js 20 or newer and npm.

```sh
cp .env.example .env
npm install
npm run dev
```

The dev server listens on port 8080.

Fill these frontend variables in `.env` from your own Supabase project:

- `VITE_SUPABASE_PROJECT_ID`
- `VITE_SUPABASE_URL` (for example `https://your-project-ref.supabase.co`)
- `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable anon key)

`.env` is gitignored. Do not commit real keys.

## Supabase

Set `project_id` in `supabase/config.toml` to your project ref. Apply the SQL in `supabase/migrations`, then deploy the functions in `supabase/functions`.

Edge functions read runtime secrets from Supabase. They are listed in `.env.example`. The usual ones are `STRIPE_SECRET_KEY`, `RESEND_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `LOVABLE_API_KEY`, and `GOOGLE_CLIENT_ID`. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are injected by Supabase.

Billing uses placeholder Stripe price ids in `src/lib/pricing.ts` and in the subscription functions. Replace those placeholders with prices from your own Stripe account before you turn checkout on.

## Google login

No Google OAuth client id is stored in this repo.

The login page asks the `get-google-client-id` edge function for a client id. That function returns the `GOOGLE_CLIENT_ID` secret. The page then loads Google Identity Services and completes sign-in with Supabase Auth.

If `GOOGLE_CLIENT_ID` is not set, the button falls back to `supabase.auth.signInWithOAuth({ provider: "google" })` and returns the browser to `/auth`.

To turn Google login on:

1. In Google Cloud Console, create an OAuth client of type Web application.
2. Under Authorized JavaScript origins, add `http://localhost:8080` and your deployed origin.
3. Under Authorized redirect URIs, add `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.
4. In Supabase Authentication, enable the Google provider. Paste the same client id and the client secret. Add `http://localhost:8080` and your deployed origin to the redirect allow list. Set the Site URL to your app origin.
5. Set the function secret `GOOGLE_CLIENT_ID` to that same client id. Leave the client secret in Supabase Auth only. Do not put it in `.env`.

A Lovable remix uses the new project's Supabase Auth Google provider and Lovable Cloud secrets. The redirect URI has to be the remix project's own `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`.

## Widget

`public/chat-widget-loader.js` calls `https://your-project-ref.supabase.co`. Change that host to your project before you embed the loader.

`public/canary` and `public/live` ship without prebuilt bundles, because those bundles would contain a live project key. Rebuild them with `./build-widget.sh`. Canary is the default. For a stable bundle, run `WIDGET_VERSION=stable ./build-widget.sh`.

## License

This project is licensed under the MIT License. Copyright (c) 2026 Interactivated Solutions. See [LICENSE](./LICENSE).
