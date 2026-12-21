// Per-tenant branding, consent, email extraction and tool filtering. Pure helpers.
export interface BrandConfig {
  white_label?: boolean | null;
  brand_name?: string | null;
  ai_name?: string | null;
  domain?: string | null;
  privacy_url?: string | null;
  terms_url?: string | null;
  consent_text?: string | null;
  appointment_calendar_link?: string | null;
  lead_recipient_email?: string | null;
  email_from_name?: string | null;
  email_from_address?: string | null;
  email_reply_to?: string | null;
  brand_disclosure?: string | null;
}

export const isWhiteLabel = (c: BrandConfig | null | undefined) => !!c && c.white_label !== false;

// ---- Provider disclosure ----
// 'open' = ZeroHassle's own sites (white_label=false, unchanged behaviour).
// 'hidden' = white-label, never disclose. 'on_request' = white-label everywhere, but the
// assistant may name the provider when the visitor explicitly asks who built/powers it.
// white_label=false always means 'open' so every existing non-white-label tenant is unchanged.
export type BrandDisclosure = 'hidden' | 'on_request' | 'open';
export function brandDisclosureOf(c: BrandConfig | null | undefined): BrandDisclosure {
  if (!isWhiteLabel(c)) return 'open';
  return c?.brand_disclosure === 'on_request' ? 'on_request' : 'hidden';
}
const PROVIDER_Q = [
  /\b(who|which\s+(company|business|platform|product|software|vendor|provider))\b.{0,40}\b(made|built|build|created|create|developed|develops|provides|provided|powers|powered|behind|makes|runs)\b/i,
  /\bpowered\s+by\b|\bwho\s+is\s+behind\b|\bwhat\s+(ai|software|platform|technology)\b.{0,30}\b(this|you|chat|bot)/i,
  /\bwie\b.{0,40}\b(gemaakt|gebouwd|ontwikkeld|levert|maakt|bouwt|zit\s+(er\s+)?achter|achter)\b/i,
  /\bwelk(e)?\s+(bedrijf|software|platform|leverancier|ai|product)\b.{0,40}\b(chat|bot|assistent|widget|achter|gebruik)/i,
  /\bwer\b.{0,40}\b(gemacht|gebaut|entwickelt|steckt\s+dahinter|betreibt|anbieter)\b|\bwelche[sr]?\s+(firma|unternehmen|software|anbieter)\b/i,
  /\bqui\b.{0,40}(cr[ée]{1,2}|fait|d[ée]velopp[ée]|fourni|derri[èe]re)(?=[\s?!.,]|$)|\bquelle\s+(entreprise|soci[ée]t[ée]|plateforme)\b/i,
  /\bqui[eé]n\b.{0,40}\b(cre[oó]|hizo|desarroll[oó]|est[aá]\s+detr[aá]s)\b/i,
];
const BOT_WORD = /\b(chat\s*bot|chatbot|bot|chat|assistant|assistent|assistente|asistente|widget|ai|ki|ia|you|jij|je|jou|u|du|vous|tu|dit|this|deze|dieser|ce)\b/i;
export function asksAboutProvider(text: string | null | undefined): boolean {
  const t = String(text || '');
  return PROVIDER_Q.some((r) => r.test(t)) && BOT_WORD.test(t);
}
// Whether the brand-leak sanitizer runs on a reply.
export function shouldSanitizeBrand(c: BrandConfig | null | undefined, lastVisitorMessage: string): boolean {
  const mode = brandDisclosureOf(c);
  if (mode === 'open') return false;
  if (mode === 'on_request' && asksAboutProvider(lastVisitorMessage)) return false;
  return true;
}

export function brandNameOf(c: BrandConfig | null | undefined): string {
  const n = (c?.brand_name || '').trim() || (c?.ai_name || '').trim()
    || (c?.domain || '').replace(/^www\./, '').split('/')[0];
  return n || 'our team';
}

export function privacyUrlOf(c: BrandConfig | null | undefined): string | null {
  if (c?.privacy_url && /^https?:\/\//.test(c.privacy_url)) return c.privacy_url;
  return isWhiteLabel(c) ? null : 'https://zerohassle.ai/privacy';
}

export function termsUrlOf(c: BrandConfig | null | undefined): string | null {
  return c?.terms_url && /^https?:\/\//.test(c.terms_url) ? c.terms_url : null;
}

export const isHubspotLink = (url?: string | null) => !!url && /(^|\.)hubspot\.com\b|hubspot/i.test(url);

// ---- Consent ----
type Lang = 'nl' | 'en' | 'de' | 'fr';
const norm = (l?: string): Lang => { const x = (l || 'en').toLowerCase().slice(0, 2); return (['nl', 'de', 'fr'].includes(x) ? x : 'en') as Lang; };

export function buildConsentNotice(c: BrandConfig | null | undefined, lang?: string): string {
  const L = norm(lang);
  const brand = brandNameOf(c);
  const privacy = privacyUrlOf(c);
  const terms = termsUrlOf(c);
  const extraTerms = terms && terms !== privacy ? terms : null;
  const hub = isHubspotLink(c?.appointment_calendar_link);
  if (c?.consent_text && c.consent_text.trim()) {
    return c.consent_text.replace(/\{privacy_url\}/g, privacy || '').replace(/\{terms_url\}/g, terms || '').replace(/\{brand\}/g, brand).replace(/\s{2,}/g, ' ').trim();
  }
  const T = {
    en: { a: `Before I can pass that on, I need your okay first. Anything you share (email, name, phone) will only go to the ${brand} team${hub ? ' (via HubSpot, our scheduling tool)' : ''}, purely so they can follow up with you.`, p: (u: string) => ` You can read how your data is handled here: ${u}.`, t: (u: string) => ` Our terms: ${u}.`, q: ` Just reply "yes" if you're happy to proceed.` },
    nl: { a: `Voordat ik dit kan doorgeven, heb ik eerst je toestemming nodig. Wat je deelt (e-mail, naam, telefoon) gaat alleen naar het team van ${brand}${hub ? ' (via HubSpot, onze planningstool)' : ''}, zodat zij contact met je kunnen opnemen.`, p: (u: string) => ` Lees hier hoe we met je gegevens omgaan: ${u}.`, t: (u: string) => ` Onze voorwaarden: ${u}.`, q: ` Antwoord met "ja" als je akkoord gaat.` },
    de: { a: `Bevor ich das weitergeben kann, brauche ich zuerst dein Einverständnis. Was du teilst (E-Mail, Name, Telefon), geht nur an das Team von ${brand}${hub ? ' (über HubSpot, unser Terminplanungstool)' : ''}, damit es sich bei dir melden kann.`, p: (u: string) => ` Wie wir mit deinen Daten umgehen, liest du hier: ${u}.`, t: (u: string) => ` Unsere Bedingungen: ${u}.`, q: ` Antworte einfach mit "ja", wenn du einverstanden bist.` },
    fr: { a: `Avant de transmettre cela, j'ai besoin de votre accord. Ce que vous partagez (e-mail, nom, téléphone) sera uniquement transmis à l'équipe ${brand}${hub ? ' (via HubSpot, notre outil de planification)' : ''}, afin qu'elle puisse vous recontacter.`, p: (u: string) => ` Vous pouvez lire comment vos données sont traitées ici : ${u}.`, t: (u: string) => ` Nos conditions : ${u}.`, q: ` Répondez simplement « oui » si vous êtes d'accord.` },
  }[L];
  return T.a + (privacy ? T.p(privacy) : '') + (extraTerms ? T.t(extraTerms) : '') + T.q;
}

export const AFFIRM_REGEX = /(^|[^\p{L}])(yes|yep|yeah|sure|ok(ay)?|ok[ée]|oke|confirm|agree(d)?|i\s+(do\s+)?consent|i\s+agree|that'?s\s+fine|go\s+ahead|proceed|sounds\s+good|ja(\s+graag)?|prima|akkoord|goed|d'accord|oui|einverstanden)(?=$|[^\p{L}])/iu;

// ---- Email extraction (visitor messages only) ----
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export function extractVisitorEmails(messages: Array<{ role: string; content: string }>): string[] {
  const seen = new Set<string>();
  for (const m of messages || []) {
    if (m?.role !== 'user') continue;
    for (const e of String(m.content || '').match(EMAIL_RE) || []) seen.add(e.toLowerCase().replace(/[.,;]+$/, ''));
  }
  return [...seen];
}

// ---- White-label sanitizer ----
export function sanitizeBrandLeaks(text: string, brandName: string): { text: string; fired: boolean } {
  if (!text) return { text, fired: false };
  let out = text;
  const before = out;
  // Markdown links pointing at zerohassle.* → keep label only
  out = out.replace(/\[([^\]]*)\]\(\s*(?:https?:\/\/)?(?:[\w-]+\.)*zerohassle\.[a-z]{2,}[^)]*\)/gi, '$1');
  // Bare URLs / domains on zerohassle.*
  out = out.replace(/(?:https?:\/\/)?(?:[\w-]+\.)*zerohassle\.[a-z]{2,}(?:\/[^\s)\]]*)?/gi, '');
  // Remaining brand mentions
  out = out.replace(/\bZero[\s-]?Hassle(?:\s+AI)?\b/gi, brandName);
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\(\s*\)/g, '');
  return { text: out, fired: out !== before };
}

// ---- Tool filtering ----
export function filterToolsForTenant<T extends { function: { name: string } }>(
  tools: T[],
  opts: { agentsOnline: boolean; handoffEnabled: boolean; schedulingAvailable: boolean },
): T[] {
  return tools.filter((t) => {
    if (t.function.name === 'request_human_support') return opts.agentsOnline && opts.handoffEnabled;
    if (t.function.name === 'schedule_callback') return opts.schedulingAvailable;
    return true;
  });
}

export function schedulingAvailableFor(c: BrandConfig | null | undefined): boolean {
  return !(isWhiteLabel(c) && !c?.appointment_calendar_link);
}

// ---- Email sender ----
const escapeHeader = (s: string) => s.replace(/["<>\r\n]/g, '').trim();
export function emailSenderFor(c: BrandConfig | null | undefined, defaultFrom: string): { from: string; replyTo?: string; whiteLabel: boolean; brand: string } {
  const wl = isWhiteLabel(c);
  const brand = brandNameOf(c);
  if (!c || !wl) {
    return { from: defaultFrom, replyTo: c?.email_reply_to || undefined, whiteLabel: false, brand };
  }
  const addrMatch = /<([^>]+)>/.exec(defaultFrom);
  const defaultAddr = addrMatch ? addrMatch[1] : defaultFrom;
  const addr = c.email_from_address || defaultAddr;
  const name = escapeHeader(c.email_from_name || brand);
  return { from: `${name} <${addr}>`, replyTo: c.email_reply_to || c.lead_recipient_email || undefined, whiteLabel: true, brand };
}

// ---- Known visitor email (prompt + tool args) ----
export const EMAIL_ARG: Record<string, string> = {
  send_email_summary: 'user_email', create_support_ticket: 'visitorEmail',
  request_human_support: 'user_email', schedule_callback: 'user_email',
};
export function fillEmailArg<T extends Record<string, unknown>>(name: string, args: T, knownEmail: string | null): T & Record<string, unknown> {
  const key = EMAIL_ARG[name];
  if (key && knownEmail && (!args[key] || !String(args[key]).trim())) (args as Record<string, unknown>)[key] = knownEmail;
  return args;
}
export function buildKnownEmailBlock(emails: string[], agentsOnline: boolean): string {
  return emails.length > 0 ? `
KNOWN VISITOR EMAIL: ${emails[0]} — never ask for it again; use it for tools (send_email_summary, create_support_ticket${agentsOnline ? ', request_human_support' : ''}).
` : '';
}
export function buildWhiteLabelBlock(c: BrandConfig | null | undefined, lastVisitorMessage = ''): string {
  if (!isWhiteLabel(c)) return '';
  const brandName = brandNameOf(c);
  const urls = [c?.privacy_url, c?.terms_url].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  const disclose = brandDisclosureOf(c) === 'on_request' && asksAboutProvider(lastVisitorMessage);
  return `
BRAND RULES (HARD — NEVER BREAK):
- You are the assistant of ${brandName}. Never mention the company, platform or vendor behind this chat software, or any of its products, policies, privacy statements or links. Speak only for ${brandName}.
${disclose
  ? `- The visitor explicitly asked who provides or built this assistant. Only for this question you may answer that it is powered by ZeroHassle (https://zerohassle.ai). Do not mention it otherwise.`
  : `- Never say you are powered by or built by anyone. If asked who made or provides this assistant, say you are ${brandName}'s own assistant and do not name any provider.`}
- Refer only to ${brandName}'s own policies${urls.length ? ` (${urls.join(', ')})` : ''} when relevant.
`;
}
// Branding fields get-widget-config exposes to the widget.
export function widgetBrandingFields(c: BrandConfig | null | undefined) {
  return { whiteLabel: isWhiteLabel(c), brandName: brandNameOf(c), privacyUrl: privacyUrlOf(c), termsUrl: termsUrlOf(c), brandDisclosure: brandDisclosureOf(c) };
}

// ---- Visitor language ----
export type VisitorLang = 'nl' | 'en' | 'de' | 'fr' | 'es';
const SUPPORTED: VisitorLang[] = ['nl', 'en', 'de', 'fr', 'es'];
const STOP: Record<VisitorLang, string[]> = {
  nl: ['de', 'het', 'een', 'ik', 'je', 'jij', 'wij', 'jullie', 'is', 'zijn', 'niet', 'wat', 'hoe', 'waar', 'mijn', 'graag', 'bestelling', 'kan', 'wil', 'met', 'voor', 'van', 'ook', 'nog', 'maar', 'heb', 'hebben', 'dank', 'bedankt', 'hallo', 'goedemorgen', 'alstublieft', 'aub', 'u', 'uw', 'een', 'ticket', 'aanmaken', 'maak', 'probleem'],
  en: ['the', 'a', 'an', 'i', 'you', 'we', 'is', 'are', 'not', 'what', 'how', 'where', 'my', 'please', 'order', 'can', 'want', 'with', 'for', 'of', 'also', 'but', 'have', 'thanks', 'thank', 'hello', 'hi', 'create', 'make', 'problem', 'need'],
  de: ['der', 'die', 'das', 'ein', 'eine', 'ich', 'du', 'wir', 'ist', 'sind', 'nicht', 'was', 'wie', 'wo', 'mein', 'meine', 'bitte', 'bestellung', 'kann', 'will', 'mit', 'für', 'von', 'auch', 'aber', 'habe', 'danke', 'hallo', 'erstellen', 'problem'],
  fr: ['le', 'la', 'les', 'un', 'une', 'je', 'vous', 'nous', 'est', 'sont', 'pas', 'quoi', 'comment', 'où', 'mon', 'ma', 'mes', 'commande', 'peux', 'veux', 'avec', 'pour', 'de', 'aussi', 'mais', "j'ai", 'merci', 'bonjour', 'créer', 'problème', 'sil', "s'il", 'plaît'],
  es: ['el', 'la', 'los', 'las', 'un', 'una', 'yo', 'usted', 'nosotros', 'es', 'son', 'no', 'qué', 'cómo', 'dónde', 'mi', 'por', 'favor', 'pedido', 'puedo', 'quiero', 'con', 'para', 'también', 'pero', 'tengo', 'gracias', 'hola', 'crear', 'problema'],
};
export function detectMessageLanguage(text: string | null | undefined): VisitorLang | null {
  const words = String(text || '').toLowerCase().replace(/[^\p{L}\s']/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const scores = SUPPORTED.map((l) => [l, words.filter((w) => STOP[l].includes(w)).length] as const).sort((a, b) => b[1] - a[1]);
  if (scores[0][1] === 0 || scores[0][1] === scores[1][1]) return null;
  return scores[0][0];
}
export function resolveVisitorLang(lastVisitorMessage: string | null | undefined, defaultLanguage?: string | null): VisitorLang {
  const d = detectMessageLanguage(lastVisitorMessage);
  if (d) return d;
  const x = String(defaultLanguage || 'en').toLowerCase().slice(0, 2) as VisitorLang;
  return SUPPORTED.includes(x) ? x : 'en';
}

// ---- Ticket confirmation (tool result) ----
const PRIO: Record<VisitorLang, Record<string, string>> = {
  en: { low: 'low', medium: 'medium', high: 'high', urgent: 'urgent' },
  nl: { low: 'laag', medium: 'normaal', high: 'hoog', urgent: 'dringend' },
  de: { low: 'niedrig', medium: 'mittel', high: 'hoch', urgent: 'dringend' },
  fr: { low: 'basse', medium: 'moyenne', high: 'haute', urgent: 'urgente' },
  es: { low: 'baja', medium: 'media', high: 'alta', urgent: 'urgente' },
};
export function ticketCreatedText(lang: string, t: { ticketNumber?: string | null; subject: string; priority?: string | null; email: string; showTicketsTab?: boolean }): string {
  const L = (SUPPORTED.includes(lang as VisitorLang) ? lang : 'en') as VisitorLang;
  const p = String(t.priority || 'medium');
  const prio = PRIO[L][p] || p;
  const M = {
    en: ['Support ticket created!', 'Ticket number', 'Subject', 'Priority', 'Email', 'Your request has been logged and the team will follow up with you at the email address provided.', 'You can view the status of this ticket in the "Support Tickets" tab.'],
    nl: ['Supportticket aangemaakt!', 'Ticketnummer', 'Onderwerp', 'Prioriteit', 'E-mail', 'Je verzoek is geregistreerd en het team neemt contact met je op via het opgegeven e-mailadres.', 'Je kunt de status van dit ticket bekijken in het tabblad "Support Tickets".'],
    de: ['Support-Ticket erstellt!', 'Ticketnummer', 'Betreff', 'Priorität', 'E-Mail', 'Deine Anfrage wurde erfasst und das Team meldet sich unter der angegebenen E-Mail-Adresse bei dir.', 'Den Status dieses Tickets findest du im Tab "Support Tickets".'],
    fr: ['Ticket de support créé !', 'Numéro de ticket', 'Sujet', 'Priorité', 'E-mail', "Votre demande a été enregistrée et l'équipe vous recontactera à l'adresse e-mail indiquée.", 'Vous pouvez suivre ce ticket dans l\'onglet « Support Tickets ».'],
    es: ['¡Ticket de soporte creado!', 'Número de ticket', 'Asunto', 'Prioridad', 'Correo electrónico', 'Tu solicitud ha quedado registrada y el equipo se pondrá en contacto contigo en el correo indicado.', 'Puedes ver el estado de este ticket en la pestaña "Support Tickets".'],
  }[L];
  return `✅ **${M[0]}**\n\n**${M[1]}:** ${t.ticketNumber ?? ''}\n**${M[2]}:** ${t.subject}\n**${M[3]}:** ${prio}\n**${M[4]}:** ${t.email}\n\n${M[5]}${t.showTicketsTab ? ' ' + M[6] : ''}`;
}

// ---- Persona fallback ----
// A tenant with knowledge or a schedule is never treated as "not configured".
export function resolvePersona(c: { ai_name?: string | null; ai_specialization?: string | null; training_data_content?: string | null; knowledge_source_website?: string | null; brand_name?: string | null; support_schedule?: unknown } | null | undefined, extra: { hasKnowledge: boolean; hasSchedule: boolean }) {
  const name = (c?.ai_name || '').trim();
  const spec = (c?.ai_specialization || '').trim();
  const configured = !!c && !!(name || spec || (c.training_data_content || '').trim() || c.knowledge_source_website || extra.hasKnowledge || extra.hasSchedule);
  const brand = (c?.brand_name || '').trim();
  return {
    configured,
    aiName: name || (brand ? `${brand} Assistant` : 'a helpful assistant'),
    aiSpecialization: spec || (brand ? `helping visitors of ${brand} with questions about its products, services, orders and opening hours` : 'helping visitors'),
  };
}
