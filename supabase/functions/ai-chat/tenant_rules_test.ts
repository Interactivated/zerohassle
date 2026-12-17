import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { computeSupportStatus } from "../_shared/supportSchedule.ts";
import {
  buildConsentNotice, extractVisitorEmails, filterToolsForTenant, sanitizeBrandLeaks, AFFIRM_REGEX, schedulingAvailableFor,
} from "../_shared/tenantBranding.ts";

const SAMPLE_HOURS = {
  support_timezone: 'Europe/Amsterdam',
  support_schedule: {
    mon: [{ open: '13:00', close: '18:00' }], tue: [{ open: '10:00', close: '18:00' }], wed: [{ open: '10:00', close: '18:00' }],
    thu: [{ open: '10:00', close: '18:00' }], fri: [{ open: '10:00', close: '18:00' }], sat: [{ open: '10:00', close: '17:00' }], sun: [],
  },
  support_online: true,
  human_handoff_enabled: true,
};

Deno.test('Monday 12:30 Amsterdam is closed, 13:30 open (winter, UTC+1)', () => {
  // 2026-12-07 is a Monday
  const closed = computeSupportStatus(SAMPLE_HOURS, new Date('2026-12-07T11:30:00Z'));
  assertEquals(closed.isOpenNow, false);
  assertEquals(closed.nextOpening, { day: 'mon', time: '13:00' });
  const open = computeSupportStatus(SAMPLE_HOURS, new Date('2026-12-07T12:30:00Z'));
  assertEquals(open.isOpenNow, true);
  assertEquals(open.agentsOnline, true);
});

Deno.test('Sunday is closed, next opening Monday 13:00', () => {
  const s = computeSupportStatus(SAMPLE_HOURS, new Date('2026-12-06T12:00:00Z'));
  assertEquals(s.isOpenNow, false);
  assertEquals(s.agentsOnline, false);
  assertEquals(s.nextOpening, { day: 'mon', time: '13:00' });
});

Deno.test('DST: summer Tuesday 09:30 UTC = 11:30 Amsterdam is open; 08:30 UTC = 10:30 open; 07:30 UTC closed', () => {
  // 2026-07-07 is a Tuesday (CEST, UTC+2)
  assertEquals(computeSupportStatus(SAMPLE_HOURS, new Date('2026-07-07T07:30:00Z')).isOpenNow, false);
  assertEquals(computeSupportStatus(SAMPLE_HOURS, new Date('2026-07-07T08:30:00Z')).isOpenNow, true);
  // 16:30 UTC = 18:30 CEST → closed
  assertEquals(computeSupportStatus(SAMPLE_HOURS, new Date('2026-07-07T16:30:00Z')).isOpenNow, false);
});

Deno.test('handoff disabled → agents never online even when open', () => {
  const s = computeSupportStatus({ ...SAMPLE_HOURS, human_handoff_enabled: false }, new Date('2026-12-07T12:30:00Z'));
  assertEquals(s.isOpenNow, true);
  assertEquals(s.agentsOnline, false);
});

Deno.test('hours text nl/en', () => {
  const s = computeSupportStatus(SAMPLE_HOURS, new Date('2026-12-07T12:30:00Z'));
  assertEquals(s.hoursText('nl'), 'ma 13:00–18:00, di–vr 10:00–18:00, za 10:00–17:00, zo gesloten (Nederlandse tijd)');
  assertEquals(s.hoursText('en'), 'Mon 13:00–18:00, Tue–Fri 10:00–18:00, Sat 10:00–17:00, Sun closed (Amsterdam time)');
});

Deno.test('no schedule → legacy behaviour', () => {
  const a = computeSupportStatus({ support_online: true, support_hours: 'Weekdays' }, new Date());
  assertEquals(a.hasSchedule, false);
  assertEquals(a.agentsOnline, true);
  assertEquals(a.hoursText('nl'), 'Weekdays');
  const b = computeSupportStatus({ support_online: false }, new Date());
  assertEquals(b.agentsOnline, false);
  assertEquals(b.hoursText('en'), null);
});

Deno.test('white-label sanitizer strips zerohassle links and names', () => {
  const r = sanitizeBrandLeaks('Powered by ZeroHassle AI. See [privacy](https://your-domain.example/privacy) or your-domain.example/x. Zero Hassle rocks', 'Example Shop');
  assert(!/zerohassle|zero hassle/i.test(r.text), r.text);
  assert(r.fired);
  assertEquals(sanitizeBrandLeaks('Hallo daar', 'Example Shop').fired, false);
});

Deno.test('consent text never mentions zerohassle for white-label tenants', () => {
  for (const lang of ['nl', 'en', 'de', 'fr']) {
    const t1 = buildConsentNotice({ white_label: true, brand_name: 'Example Shop', privacy_url: 'https://example-shop.test/voorwaarden' }, lang);
    assert(!/zerohassle/i.test(t1), t1);
    assert(t1.includes('Example Shop') && t1.includes('https://example-shop.test/voorwaarden'));
    assert(!/hubspot/i.test(t1));
    const t2 = buildConsentNotice({ white_label: true, brand_name: 'X' }, lang);
    assert(!/zerohassle|http/i.test(t2), t2);
  }
  assert(/hubspot/i.test(buildConsentNotice({ white_label: true, brand_name: 'I', appointment_calendar_link: 'https://meetings.hubspot.com/a' }, 'en')));
  assert(buildConsentNotice({ white_label: false }, 'en').includes('your-domain.example/privacy'));
});

Deno.test('affirmatives in nl/de/fr', () => {
  for (const w of ['ja', 'Prima', 'akkoord', 'oké', 'oke', 'ok', 'ja graag', "d'accord", 'oui', 'einverstanden', 'yes']) assert(AFFIRM_REGEX.test(w), w);
  assert(!AFFIRM_REGEX.test('nee'));
});

Deno.test('email extraction uses visitor messages only', () => {
  const e = extractVisitorEmails([
    { role: 'assistant', content: 'mail shop@example-shop.test' },
    { role: 'user', content: 'mijn mail is Jan@Example.com.' },
    { role: 'user', content: 'again jan@example.com' },
  ]);
  assertEquals(e, ['jan@example.com']);
});

Deno.test('tool filtering', () => {
  const tools = ['request_human_support', 'send_email_summary', 'create_support_ticket', 'schedule_callback', 'lookup_tickets']
    .map((name) => ({ function: { name } }));
  const names = (o: any) => filterToolsForTenant(tools, o).map((t) => t.function.name);
  const off = names({ agentsOnline: false, handoffEnabled: true, schedulingAvailable: true });
  assert(!off.includes('request_human_support') && off.includes('create_support_ticket') && off.includes('send_email_summary'));
  const noHandoff = names({ agentsOnline: true, handoffEnabled: false, schedulingAvailable: false });
  assert(!noHandoff.includes('request_human_support') && !noHandoff.includes('schedule_callback') && noHandoff.includes('create_support_ticket'));
  assert(names({ agentsOnline: true, handoffEnabled: true, schedulingAvailable: true }).includes('request_human_support'));
  assertEquals(schedulingAvailableFor({ white_label: true }), false);
  assertEquals(schedulingAvailableFor({ white_label: false }), true);
});

// ---- Follow-up: ticket language, terms link, persona fallback, provider disclosure ----
import {
  ticketCreatedText, resolveVisitorLang, termsUrlOf, widgetBrandingFields, resolvePersona,
  brandDisclosureOf, asksAboutProvider, shouldSanitizeBrand, buildWhiteLabelBlock, emailSenderFor,
} from "../_shared/tenantBranding.ts";

const BABA_BRAND = { white_label: true, brand_name: 'Example Shop', default_language: 'nl', privacy_url: 'https://example-shop.test/voorwaarden', terms_url: 'https://example-shop.test/voorwaarden' } as any;

Deno.test('ticket confirmation is Dutch for a Dutch visitor / nl widget, no ZeroHassle', () => {
  const lang = resolveVisitorLang('Kun je een ticket aanmaken voor mijn bestelling?', 'nl');
  assertEquals(lang, 'nl');
  const t = ticketCreatedText(lang, { ticketNumber: 'TKT-1', subject: 'Levering', priority: 'medium', email: 'delivered@resend.dev' });
  assert(t.includes('Supportticket aangemaakt!'));
  assert(t.includes('Ticketnummer') && t.includes('normaal'));
  assert(!/zerohassle/i.test(t));
  assertEquals(resolveVisitorLang('ok', 'nl'), 'nl'); // no clear signal → widget default
});
Deno.test('ticket confirmation in en/de/fr/es and fallback en', () => {
  for (const [l, h] of [['en', 'Support ticket created!'], ['de', 'Support-Ticket erstellt!'], ['fr', 'Ticket de support créé'], ['es', 'Ticket de soporte creado'], ['xx', 'Support ticket created!']]) {
    assert(ticketCreatedText(l, { subject: 's', email: 'a@b.co' }).includes(h), l);
  }
  assertEquals(resolveVisitorLang(null, 'pt'), 'en');
});

Deno.test('termsUrl exposed; consent shows terms only when it differs from privacy', () => {
  assertEquals(widgetBrandingFields(BABA_BRAND).termsUrl, 'https://example-shop.test/voorwaarden');
  const same = buildConsentNotice(BABA_BRAND, 'nl');
  assertEquals(same.split('https://example-shop.test/voorwaarden').length - 1, 1);
  const diff = buildConsentNotice({ ...BABA_BRAND, terms_url: 'https://shop.example/terms' }, 'nl');
  assert(diff.includes('https://shop.example/terms') && diff.includes('https://example-shop.test/voorwaarden'));
  assertEquals(termsUrlOf({ terms_url: null }), null);
  assertEquals(widgetBrandingFields({ white_label: true }).termsUrl, null);
});

Deno.test('persona fallback: knowledge or schedule means configured, empty means not', () => {
  const p = resolvePersona({ ai_name: '', ai_specialization: '', training_data_content: 'Products...', brand_name: 'Example Shop' }, { hasKnowledge: false, hasSchedule: false });
  assertEquals(p.configured, true);
  assertEquals(p.aiName, 'Example Shop Assistant');
  assertEquals(resolvePersona({ brand_name: 'X' }, { hasKnowledge: false, hasSchedule: true }).configured, true);
  assertEquals(resolvePersona({ brand_name: 'X' }, { hasKnowledge: true, hasSchedule: false }).configured, true);
  assertEquals(resolvePersona({}, { hasKnowledge: false, hasSchedule: false }).configured, false);
  // unchanged defaults for tenants without brand
  assertEquals(resolvePersona({ training_data_content: 'x' }, { hasKnowledge: false, hasSchedule: false }).aiName, 'a helpful assistant');
});

const DEV = { white_label: true, brand_disclosure: 'on_request', brand_name: 'ZeroHassle Dev Shop', domain: 'your-domain.example' } as any;
const ASK_NL = 'wie heeft deze chatbot gemaakt?';
Deno.test('provider question detection', () => {
  for (const q of [ASK_NL, 'Who built this chatbot?', 'Which company powers this assistant?', 'Wer hat diesen Chatbot entwickelt?', 'Qui a créé ce chatbot ?', 'what AI is this bot']) assert(asksAboutProvider(q), q);
  for (const q of ['Wat zijn jullie openingstijden?', 'Who can help me with my order?', 'Waar is mijn pakket?']) assert(!asksAboutProvider(q), q);
});
Deno.test('hidden never discloses, even when asked', () => {
  assertEquals(brandDisclosureOf(BABA_BRAND), 'hidden');
  assertEquals(brandDisclosureOf({ white_label: true, brand_disclosure: 'open' }), 'hidden'); // white_label wins
  assert(shouldSanitizeBrand(BABA_BRAND, ASK_NL));
  assert(!/zerohassle/i.test(buildWhiteLabelBlock(BABA_BRAND, ASK_NL)));
  assertEquals(sanitizeBrandLeaks('Gemaakt door ZeroHassle, zie https://your-domain.example', 'Example Shop').text.includes('ZeroHassle'), false);
});
Deno.test('on_request: no ZeroHassle by default, discloses only on a provider question', () => {
  assertEquals(brandDisclosureOf(DEV), 'on_request');
  const normal = 'Wat kost verzending?';
  assert(shouldSanitizeBrand(DEV, normal));
  assert(!/zerohassle/i.test(buildWhiteLabelBlock({ ...DEV, brand_name: 'Dev Shop' }, normal)));
  for (const l of ['nl', 'en', 'de', 'fr']) assert(!/zerohassle/i.test(buildConsentNotice({ ...DEV, brand_name: 'Dev Shop' }, l)), l);
  const s = emailSenderFor({ ...DEV, brand_name: 'Dev Shop' }, 'ZeroHassle <noreply@example.com>');
  assertEquals(s.whiteLabel, true);
  assert(s.from.startsWith('Dev Shop <'));
  assertEquals(widgetBrandingFields(DEV).whiteLabel, true);
  assertEquals(widgetBrandingFields(DEV).privacyUrl, null);
  // asked → prompt allows it and sanitizer is skipped
  assert(!shouldSanitizeBrand(DEV, ASK_NL));
  assert(/ZeroHassle/.test(buildWhiteLabelBlock(DEV, ASK_NL)));
});
Deno.test('open (white_label=false) unchanged', () => {
  const zh = { white_label: false, domain: 'your-domain.example' };
  assertEquals(brandDisclosureOf(zh), 'open');
  assertEquals(brandDisclosureOf({ white_label: false, brand_disclosure: 'hidden' }), 'open');
  assert(!shouldSanitizeBrand(zh, 'hi'));
  assertEquals(buildWhiteLabelBlock(zh, ASK_NL), '');
  assertEquals(widgetBrandingFields(zh).privacyUrl, 'https://your-domain.example/privacy');
});
