
## Widget themes
- New widget looks are added as a new `widget_variant` value whose markup hooks (`data-zh=*`) and scoped stylesheet (`src/widget/<theme>.css`, injected only for that variant) are gated on the variant, so existing variants render byte-for-byte the same. Why: shared canary/live bundles serve every customer.
- `atlas-dark` reuses dark-minimal layout/logic; its accent is the owner's primary_color unless it is the legacy #1E3A8A (then #2363d1), and it never requests web fonts. Why: host sites already load Inter/Space Grotesk; no render-blocking requests.
- Widget minification must never use terser `booleans_as_integers` (CI or local). Why: it turns `false && <X/>` into `0 && <X/>`, which React renders as a literal "0".
- Canary builds keep earlier versioned files (`emptyOutDir: !isCanary`); live builds still empty `public/live`. Why: older loaders may still reference previous canary bundles.

## Tenants (ai-chat, widget, emails)
- `widget_configurations.white_label` (default true) gates all ZeroHassle mentions: prompts, replies (post-processed by `sanitizeBrandLeaks`), visitor emails and widget UI. Only ZeroHassle's own widgets set it false. `brand_disclosure` ('hidden'|'on_request'|'open') refines it via `brandDisclosureOf`; white_label=false always means 'open'. Why: client tenants must never see ZeroHassle branding; your-domain.example discloses only on request.
- Tenant notifications go to `lead_recipient_email`; each function falls back to its legacy recipient when null. Internal ops alerts (empty transcript) stay internal. Why: one per-tenant setting, no behaviour change for unset tenants.
- Opening hours come from `computeSupportStatus` (`_shared/supportSchedule.ts`, IANA timezone, pure + Deno-tested); `agentsOnline` drives `request_human_support` availability, all other tools are always attached. Why: offline tenants must keep tickets/email tools the prompt promises.
- One visitor message = one `clientMessageId` = one `chat_turns` row (`ai-chat/turns.ts`): completed → replay, processing → wait, failed → retry. Requests without the id keep legacy behaviour. Why: duplicate replies and silent failures.
