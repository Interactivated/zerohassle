// Follow-up test plan (a–f). Pure / fake-only: no network, no real database.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeSupportStatus } from "../_shared/supportSchedule.ts";
import {
  buildConsentNotice, extractVisitorEmails, filterToolsForTenant, sanitizeBrandLeaks, schedulingAvailableFor,
  fillEmailArg, buildKnownEmailBlock, buildWhiteLabelBlock, widgetBrandingFields, emailSenderFor, privacyUrlOf,
} from "../_shared/tenantBranding.ts";
import { loadEmailBrand } from "../_shared/emailBrand.ts";
import { withTurnTracking } from "./turns.ts";

const SCHED = {
  mon: [{ open: '13:00', close: '18:00' }], tue: [{ open: '10:00', close: '18:00' }], wed: [{ open: '10:00', close: '18:00' }],
  thu: [{ open: '10:00', close: '18:00' }], fri: [{ open: '10:00', close: '18:00' }], sat: [{ open: '10:00', close: '17:00' }], sun: [],
};
const EXAMPLE_SHOP = {
  id: '00000000-0000-4000-8000-000000000003', domain: 'example-shop.test', ai_name: 'Example Shop Assistant',
  brand_name: 'Example Shop', white_label: true, human_handoff_enabled: false, support_online: false,
  support_timezone: 'Europe/Amsterdam', support_schedule: SCHED,
  schedule_label: 'Shop and phone hours',
  privacy_url: 'https://example-shop.test/voorwaarden', terms_url: 'https://example-shop.test/voorwaarden',
  lead_recipient_email: 'shop@example-shop.test', email_from_name: 'Example Shop', email_reply_to: 'shop@example-shop.test',
  appointment_calendar_link: null,
};
const ZH = { domain: 'your-domain.example', white_label: false, support_online: true, support_hours: 'Monday-Friday, 9am-5pm EST', appointment_calendar_link: null };
const at = (iso: string) => computeSupportStatus(EXAMPLE_SHOP, new Date(iso));
const noZH = (s: string) => !/zero\s?-?hassle/i.test(s);

// ---- a. schedule ----
Deno.test('a1 Mon 12:59 closed / 13:00 open (CET)', () => {
  assertFalse(at('2026-12-07T11:59:00Z').isOpenNow); assert(at('2026-12-07T12:00:00Z').isOpenNow);
});
Deno.test('a2 Wed 17:59 open / 18:00 closed', () => {
  assert(at('2026-12-09T16:59:00Z').isOpenNow); assertFalse(at('2026-12-09T17:00:00Z').isOpenNow);
});
Deno.test('a3 Sat 16:59 open / 17:00 closed', () => {
  assert(at('2026-12-12T15:59:00Z').isOpenNow); assertFalse(at('2026-12-12T16:00:00Z').isOpenNow);
});
Deno.test('a4 Sun 12:00 closed, next opening Mon 13:00', () => {
  const s = at('2026-12-13T11:00:00Z'); assertFalse(s.isOpenNow); assertEquals(s.nextOpening, { day: 'mon', time: '13:00' });
});
Deno.test('a5 summer (CEST, UTC+2): Mon 12:59 closed / 13:00 open', () => {
  assertFalse(at('2026-07-06T10:59:00Z').isOpenNow); assert(at('2026-07-06T11:00:00Z').isOpenNow);
});
Deno.test('a6 winter (CET) label says Mon 13:00', () => {
  assertEquals(at('2026-12-07T12:00:00Z').localTimeLabel, 'Mon 13:00 (Europe/Amsterdam)');
});
Deno.test('a7 handoff disabled → agentsOnline false even while open', () => {
  assertFalse(at('2026-12-09T12:00:00Z').agentsOnline);
});
Deno.test('a8 no schedule → support_online + stored support_hours unchanged', () => {
  const s = computeSupportStatus(ZH, new Date());
  assertEquals(s.hasSchedule, false); assertEquals(s.agentsOnline, true);
  assertEquals(s.hoursText('en'), 'Monday-Friday, 9am-5pm EST'); assertEquals(s.hoursText('nl'), 'Monday-Friday, 9am-5pm EST');
  assertEquals(computeSupportStatus({ ...ZH, support_online: false }, new Date()).agentsOnline, false);
});

// ---- b. tools ----
const TOOL_NAMES = ['create_support_ticket', 'send_email_summary', 'request_human_support', 'lookup_tickets', 'recover_tickets',
  'verify_ticket_otp', 'close_conversation', 'submit_rating', 'schedule_callback'];
const TOOLS = TOOL_NAMES.map((name) => ({ type: 'function', function: { name } }));
const toolsFor = (cfg: any, now: Date) => {
  const st = computeSupportStatus(cfg, now);
  return filterToolsForTenant(TOOLS, { agentsOnline: st.agentsOnline, handoffEnabled: cfg.human_handoff_enabled !== false, schedulingAvailable: schedulingAvailableFor(cfg) })
    .map((t) => t.function.name);
};
for (const [label, iso] of [['open', '2026-12-09T12:00:00Z'], ['closed', '2026-12-13T11:00:00Z']]) {
  Deno.test(`b1 Example Shop (${label}): no request_human_support; ticket + email summary present`, () => {
    const names = toolsFor(EXAMPLE_SHOP, new Date(iso));
    assertFalse(names.includes('request_human_support'));
    assert(names.includes('create_support_ticket')); assert(names.includes('send_email_summary'));
    assertFalse(names.includes('schedule_callback')); // white-label, no calendar link
  });
}
Deno.test('b2 online tenant without schedule → identical tool list to before', () => {
  assertEquals(toolsFor(ZH, new Date()), TOOL_NAMES);
});

// ---- c. idempotency with a fake Supabase client ----
function fakeDb(init: Record<string, any[]> = {}) {
  const tables: Record<string, any[]> = { chat_turns: [], chat_messages: [], chat_conversations: [], ...init };
  let seq = 0;
  const from = (name: string) => {
    const rows = tables[name] ||= [];
    let filters: Array<(r: any) => boolean> = []; let mode: 'select' | 'update' | 'insert' = 'select'; let patch: any = null; let inserted: any = null;
    let order: { col: string; asc: boolean } | null = null; let lim = Infinity;
    const run = () => {
      if (mode === 'insert') return { data: inserted, error: null };
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (mode === 'update') { hit.forEach((r) => Object.assign(r, patch)); }
      if (order) hit = [...hit].sort((a, b) => (a[order!.col] > b[order!.col] ? 1 : -1) * (order!.asc ? 1 : -1));
      return { data: hit.slice(0, lim), error: null };
    };
    const q: any = {
      select: () => q, eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q), neq: (c: string, v: any) => (filters.push((r) => r[c] !== v), q),
      is: (c: string, v: any) => (filters.push((r) => (r[c] ?? null) === v), q), gte: (c: string, v: any) => (filters.push((r) => r[c] >= v), q),
      order: (col: string, o: any) => (order = { col, asc: o?.ascending !== false }, q), limit: (n: number) => (lim = n, q),
      insert: (row: any) => {
        mode = 'insert';
        if (rows.some((r) => r.conversation_id === row.conversation_id && r.client_message_id === row.client_message_id)) {
          inserted = null; q.__err = { code: '23505' }; return q;
        }
        inserted = { id: `t${++seq}`, attempts: 1, updated_at: new Date().toISOString(), ...row }; rows.push(inserted); return q;
      },
      update: (p: any) => (mode = 'update', patch = p, q),
      maybeSingle: async () => { if (q.__err) return { data: null, error: q.__err }; const r = run(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: null }; },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    };
    return q;
  };
  return { tables, client: { from } };
}
const req = (cmid: string) => new Request('http://x/ai-chat', { method: 'POST', body: JSON.stringify({ message: 'hoi', conversationId: 'c1', clientMessageId: cmid }) });
const modelReply = (db: any, text: string) => async () => {
  db.tables.chat_messages.push({ id: `m${db.tables.chat_messages.length + 1}`, conversation_id: 'c1', role: 'assistant', is_human_agent: false, content: text, created_at: new Date(Date.now() + 5).toISOString() });
  return new Response(JSON.stringify({ response: text }), { headers: { 'Content-Type': 'application/json' } });
};

Deno.test('c1 first call processes and completes', async () => {
  const db = fakeDb(); let calls = 0; const inner = modelReply(db, 'Antwoord 1');
  const h = withTurnTracking(async (r) => (calls++, inner()), { client: db.client });
  const res = await h(req('cmid-00000001')); assertEquals((await res.json()).response, 'Antwoord 1');
  assertEquals(calls, 1); assertEquals(db.tables.chat_turns[0].status, 'completed');
  assertEquals(db.tables.chat_turns[0].assistant_message_id, 'm1');
  assertEquals(db.tables.chat_messages[0].reply_to_client_message_id, 'cmid-00000001');
});
Deno.test('c2 second call with the same clientMessageId replays without calling the model', async () => {
  const db = fakeDb(); let calls = 0; const inner = modelReply(db, 'Antwoord 1');
  const h = withTurnTracking(async () => (calls++, inner()), { client: db.client });
  await (await h(req('cmid-00000002'))).text();
  const body = await (await h(req('cmid-00000002'))).json();
  assertEquals(calls, 1); assertEquals(body.response, 'Antwoord 1'); assertEquals(body.replayed, true);
  assertEquals(db.tables.chat_messages.length, 1);
});
Deno.test('c3 concurrent processing turn waits and returns the same reply', async () => {
  const db = fakeDb({ chat_turns: [{ id: 'tX', conversation_id: 'c1', client_message_id: 'cmid-00000003', status: 'processing', attempts: 1, updated_at: new Date().toISOString() }] });
  let calls = 0;
  setTimeout(() => {
    db.tables.chat_messages.push({ id: 'mX', conversation_id: 'c1', role: 'assistant', content: 'Zelfde antwoord', reply_to_client_message_id: 'cmid-00000003', created_at: new Date().toISOString() });
    db.tables.chat_turns[0].status = 'completed';
  }, 30);
  const h = withTurnTracking(async () => (calls++, new Response('{}')), { client: db.client, pollMs: 10, maxWaitMs: 1000 });
  const body = await (await h(req('cmid-00000003'))).json();
  assertEquals(calls, 0); assertEquals(body.response, 'Zelfde antwoord');
});
Deno.test('c4 failed turn logs error_code, retry runs once with attempts=2', async () => {
  const db = fakeDb(); let calls = 0;
  const failing = withTurnTracking(async () => (calls++, new Response(JSON.stringify({ error: 'rate' }), { status: 429 })), { client: db.client });
  assertEquals((await failing(req('cmid-00000004'))).status, 429);
  assertEquals(db.tables.chat_turns[0].status, 'failed'); assertEquals(db.tables.chat_turns[0].error_code, 'http_429');
  const inner = modelReply(db, 'Nu wel');
  const ok = withTurnTracking(async () => (calls++, inner()), { client: db.client });
  assertEquals((await (await ok(req('cmid-00000004'))).json()).response, 'Nu wel');
  assertEquals(calls, 2); assertEquals(db.tables.chat_turns[0].attempts, 2); assertEquals(db.tables.chat_turns[0].status, 'completed');
});
Deno.test('c5 requests without clientMessageId pass straight through (legacy bundles)', async () => {
  const db = fakeDb(); let calls = 0;
  const h = withTurnTracking(async () => (calls++, new Response('{"response":"x"}')), { client: db.client });
  await (await h(new Request('http://x', { method: 'POST', body: JSON.stringify({ message: 'a', conversationId: 'c1' }) }))).text();
  assertEquals(calls, 1); assertEquals(db.tables.chat_turns.length, 0);
});

// ---- d. known email ----
Deno.test('d1 Dutch "Mijn e mail is ..." is extracted', () => {
  assertEquals(extractVisitorEmails([{ role: 'assistant', content: 'Wat is je e-mail?' }, { role: 'user', content: 'Mijn e mail is test.visitor@example.com' }]), ['test.visitor@example.com']);
});
Deno.test('d2 prompt block includes KNOWN VISITOR EMAIL', () => {
  assert(buildKnownEmailBlock(['test.visitor@example.com'], false).includes('KNOWN VISITOR EMAIL: test.visitor@example.com'));
  assertEquals(buildKnownEmailBlock([], false), '');
});
Deno.test('d3 fillEmailArg fills missing tool emails, keeps given ones', () => {
  assertEquals(fillEmailArg('create_support_ticket', { subject: 'x' }, 'test.visitor@example.com').visitorEmail, 'test.visitor@example.com');
  assertEquals(fillEmailArg('send_email_summary', { user_email: '' }, 'test.visitor@example.com').user_email, 'test.visitor@example.com');
  assertEquals(fillEmailArg('send_email_summary', { user_email: 'other@example.com' }, 'test.visitor@example.com').user_email, 'other@example.com');
});

// ---- e. white-label (Example Shop) ----
const example-shopTenantPrompt = (lang: string) => {
  const st = computeSupportStatus(EXAMPLE_SHOP, new Date('2026-12-09T12:00:00Z'));
  return [buildWhiteLabelBlock(EXAMPLE_SHOP), `${EXAMPLE_SHOP.schedule_label}: ${st.hoursText(lang)}`,
    `Consent example: ${buildConsentNotice(EXAMPLE_SHOP, lang)}`, buildKnownEmailBlock(['test.visitor@example.com'], st.agentsOnline)].join('\n');
};
for (const lang of ['nl', 'en']) {
  Deno.test(`e1 Example Shop tenant prompt blocks (${lang}): no zerohassle / hubspot`, () => {
    const p = example-shopTenantPrompt(lang);
    assert(noZH(p), p); assertFalse(/hubspot/i.test(p)); assert(p.includes('Example Shop'));
    assertFalse(p.includes('request_human_support'));
  });
}
for (const lang of ['nl', 'en', 'de', 'fr']) {
  Deno.test(`e2 consent notice (${lang}) links example-shop.test/voorwaarden, no zerohassle`, () => {
    const n = buildConsentNotice(EXAMPLE_SHOP, lang); assert(n.includes('example-shop.test/voorwaarden')); assert(noZH(n));
  });
}
Deno.test('e3 sanitizeBrandLeaks strips your-domain.example/privacy and renames ZeroHassle', () => {
  const r = sanitizeBrandLeaks('Lees https://your-domain.example/privacy. ZeroHassle helpt je.', 'Example Shop');
  assert(r.fired); assert(noZH(r.text)); assert(r.text.includes('Example Shop helpt je'));
});
Deno.test('e4 get-widget-config branding for Example Shop', () => {
  const f = widgetBrandingFields(EXAMPLE_SHOP);
  assertEquals(f, { whiteLabel: true, brandName: 'Example Shop', privacyUrl: 'https://example-shop.test/voorwaarden', termsUrl: EXAMPLE_SHOP.terms_url ?? null, brandDisclosure: 'hidden' });
  assertEquals(widgetBrandingFields({ ...EXAMPLE_SHOP, privacy_url: null }).privacyUrl, null);
});
Deno.test('e5 visitor email branding for Example Shop: no zerohassle except From-address fallback', async () => {
  const fake = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: EXAMPLE_SHOP }) }) }) }) };
  const b = await loadEmailBrand(fake, EXAMPLE_SHOP.id);
  assertEquals(b.logoHtml('<img src="https://your-domain.example/logo.png">'), '');
  assert(noZH(b.footerText)); assert(b.footerText.includes('Example Shop'));
  const from = b.from('ZeroHassle Support <noreply@example.com>');
  assertEquals(from, 'Example Shop <noreply@example.com>');
  assert(noZH(from.replace(/<[^>]+>/, ''))); assertEquals(b.replyTo, 'shop@example-shop.test');
});

// ---- f. non-white-label (your-domain.example) ----
Deno.test('f1 your-domain.example keeps ZeroHassle consent link, sender and hours', () => {
  const n = buildConsentNotice(ZH, 'en'); assert(n.includes('https://your-domain.example/privacy'));
  assertEquals(privacyUrlOf(ZH), 'https://your-domain.example/privacy');
  assertEquals(buildWhiteLabelBlock(ZH), '');
  assertEquals(emailSenderFor(ZH, 'ZeroHassle Chat Bot <ops@example.com>').from, 'ZeroHassle Chat Bot <ops@example.com>');
  assert(schedulingAvailableFor(ZH)); // default HubSpot calendar stays offered
  assertEquals(widgetBrandingFields(ZH).whiteLabel, false);
});
