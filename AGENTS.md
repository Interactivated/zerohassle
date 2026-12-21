
## Widget themes
- New widget looks are added as a new `widget_variant` value whose markup hooks (`data-zh=*`) and scoped stylesheet (`src/widget/<theme>.css`, injected only for that variant) are gated on the variant, so existing variants render byte-for-byte the same. Why: shared canary/live bundles serve every customer.
- `atlas-dark` reuses dark-minimal layout/logic; its accent is the owner's primary_color unless it is the legacy #1E3A8A (then #2363d1), and it never requests web fonts. Why: host sites already load Inter/Space Grotesk; no render-blocking requests.
- Widget minification must never use terser `booleans_as_integers` (CI or local). Why: it turns `false && <X/>` into `0 && <X/>`, which React renders as a literal "0".
- Canary builds keep earlier versioned files (`emptyOutDir: !isCanary`); live builds still empty `public/live`. Why: older loaders may still reference previous canary bundles.

## Tenants (ai-chat, widget, emails)
- `widget_configurations.white_label` (default true) gates all ZeroHassle mentions: prompts, replies (post-processed by `sanitizeBrandLeaks`), visitor emails and widget UI. Only ZeroHassle's own widgets set it false. `brand_disclosure` ('hidden'|'on_request'|'open') refines it via `brandDisclosureOf`; white_label=false always means 'open'. Why: client tenants must never see ZeroHassle branding; zerohassle.dev discloses only on request.
- Tenant notifications go to `lead_recipient_email`; each function falls back to its legacy recipient when null. Internal ops alerts (empty transcript) stay internal. Why: one per-tenant setting, no behaviour change for unset tenants.
- Opening hours come from `computeSupportStatus` (`_shared/supportSchedule.ts`, IANA timezone, pure + Deno-tested); `agentsOnline` drives `request_human_support` availability, all other tools are always attached. Why: offline tenants must keep tickets/email tools the prompt promises.
- One visitor message = one `clientMessageId` = one `chat_turns` row (`ai-chat/turns.ts`): completed → replay, processing → wait, failed → retry. Requests without the id keep legacy behaviour. Why: duplicate replies and silent failures.

## Backend access rules
- Edge functions using the service role authorise the caller in code first: `authorizeConversationCaller` for anything taking a `conversationId`, `verifyUserWidgetManageAccess` for widget settings/knowledge, `requireCronOrAdmin` for scheduled jobs. Why: the service role bypasses RLS and the gateway JWT check accepts the public anon key.
- Ticket endpoints (`send-ticket-message`, `send-ticket-email`, uploads) authorise with `authorizeTicketCaller`; agent actions need `mayActAsAgent`. Browsers never write to the `chat-attachments` bucket: uploads go through `widget-upload-attachment`. Why: `verify_jwt` accepts the anon key, and anonymous visitors cannot hold storage rights.
- Visitor session IDs are minted and HMAC-signed by `sign-visitor-session`; no RLS policy or function trusts `x-visitor-session-id`. Client-made IDs are honoured only while `LEGACY_WIDGET_COMPAT` is on. Why: unsigned headers let anyone read a chat.
- Client IPs come from `getClientIP` (`_shared/rate-limit.ts`), never from the first `x-forwarded-for` entry. Why: that entry is caller-controlled.

## Code quality gates
- `tsconfig.app.json` is strict and `eslint .` must report 0 errors; CI (`ci-tests.yml`) fails on typecheck, lint, vitest, build or Deno test failures. Why: public open-source repo.
- No real mailbox in code: fallback sender/recipients come from `_shared/email-defaults.ts` (`DEFAULT_FROM_EMAIL`, `SUPPORT_EMAIL`, `CONTACT_EMAIL`), with `example.com` placeholders. Why: public open-source repo.
- Dependency changes update both `bun.lock` (CI tests) and `package-lock.json` (widget build workflow); no `bun.lockb`. `vite.config.ts` pins `BUILD_TARGET` to the old Vite 5 browser floor. Why: Dependabot scans every lockfile, and embedded widgets must keep working in older browsers.
- No `any`: the only allowed aliases are `Dynamic` (`ai-chat/types.ts`) and `InvokeData` (`src/utils/widgetSupabaseClient.ts`). Shared edge helpers take `DbClient` + `table()`/`rpc()` from `_shared/types.ts`. Why: functions pin different supabase-js versions whose client types do not match.

