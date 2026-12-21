// Pure, timezone-aware support schedule evaluation. No I/O — safe to unit test.
export type Slot = { open: string; close: string };
export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type Schedule = Partial<Record<DayKey, Slot[]>>;

export interface ScheduleConfig {
  support_timezone?: string | null;
  support_schedule?: Schedule | null;
  support_hours?: string | null;
  support_online?: boolean | null;
  human_handoff_enabled?: boolean | null;
}

export interface SupportStatus {
  hasSchedule: boolean;
  isOpenNow: boolean;
  localTimeLabel: string | null;
  hoursText: (lang?: string) => string | null;
  nextOpening: { day: DayKey; time: string } | null;
  agentsOnline: boolean;
}

export const DAY_KEYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const EN_DAYS: Record<DayKey, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const NL_DAYS: Record<DayKey, string> = { mon: 'ma', tue: 'di', wed: 'wo', thu: 'do', fri: 'vr', sat: 'za', sun: 'zo' };
const SHORT_TO_KEY: Record<string, DayKey> = { Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat', Sun: 'sun' };

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const toMin = (t: string) => { const m = TIME_RE.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

function cleanSchedule(s: unknown): Schedule | null {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const out: Schedule = {};
  let any = false;
  for (const d of DAY_KEYS) {
    const slots = (s as Record<string, unknown>)[d];
    const valid = Array.isArray(slots)
      ? (slots as Array<{ open: string; close: string } | null | undefined>)
          .filter((x): x is { open: string; close: string } => Boolean(x && TIME_RE.test(x.open) && TIME_RE.test(x.close) && toMin(x.close) > toMin(x.open)))
          .map((x) => ({ open: x.open, close: x.close }))
      : [];
    out[d] = valid;
    if (valid.length) any = true;
  }
  // A schedule object with no open slot at all still counts as "always closed".
  return any || Object.keys(s as object).length > 0 ? out : null;
}

function localParts(now: Date, tz: string): { day: DayKey; minutes: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const hh = get('hour').padStart(2, '0') === '24' ? '00' : get('hour').padStart(2, '0');
  const mm = get('minute').padStart(2, '0');
  return { day: SHORT_TO_KEY[get('weekday')] || 'mon', minutes: Number(hh) * 60 + Number(mm), hhmm: `${hh}:${mm}` };
}

export function timezoneCity(tz: string): string {
  const last = tz.split('/').pop() || tz;
  return last.replace(/_/g, ' ');
}

function tzSuffix(tz: string, lang: string): string {
  const city = timezoneCity(tz);
  if (lang === 'nl') {
    if (tz === 'Europe/Amsterdam') return '(Nederlandse tijd)';
    if (tz === 'Europe/Brussels') return '(Belgische tijd)';
    return `(tijd in ${city})`;
  }
  return `(${city} time)`;
}

export function renderSchedule(schedule: Schedule, tz: string, lang = 'en'): string {
  const isNl = (lang || '').toLowerCase().startsWith('nl');
  const names = isNl ? NL_DAYS : EN_DAYS;
  const closed = isNl ? 'gesloten' : 'closed';
  const sig = (d: DayKey) => (schedule[d] || []).map((s) => `${s.open}–${s.close}`).join(', ');
  const groups: Array<{ from: DayKey; to: DayKey; text: string }> = [];
  for (const d of DAY_KEYS) {
    const text = sig(d) || closed;
    const g = groups[groups.length - 1];
    if (g && g.text === text) g.to = d; else groups.push({ from: d, to: d, text });
  }
  const body = groups.map((g) => `${g.from === g.to ? names[g.from] : `${names[g.from]}–${names[g.to]}`} ${g.text}`).join(', ');
  return `${body} ${tzSuffix(tz, isNl ? 'nl' : 'en')}`;
}

export function computeSupportStatus(config: ScheduleConfig | null | undefined, now: Date = new Date()): SupportStatus {
  const cfg = config || {};
  const handoff = cfg.human_handoff_enabled !== false;
  const onlineFlag = cfg.support_online !== false;
  const tz = isValidTimezone(cfg.support_timezone) ? cfg.support_timezone : null;
  const schedule = tz ? cleanSchedule(cfg.support_schedule) : null;

  if (!tz || !schedule) {
    const legacy = typeof cfg.support_hours === 'string' && cfg.support_hours.trim() ? cfg.support_hours.trim() : null;
    return {
      hasSchedule: false,
      isOpenNow: onlineFlag,
      localTimeLabel: null,
      hoursText: () => legacy,
      nextOpening: null,
      agentsOnline: handoff && onlineFlag,
    };
  }

  const { day, minutes, hhmm } = localParts(now, tz);
  const today = schedule[day] || [];
  const isOpenNow = today.some((s) => minutes >= toMin(s.open) && minutes < toMin(s.close));

  let nextOpening: SupportStatus['nextOpening'] = null;
  if (!isOpenNow) {
    const startIdx = DAY_KEYS.indexOf(day);
    for (let i = 0; i <= 7 && !nextOpening; i++) {
      const d = DAY_KEYS[(startIdx + i) % 7];
      const slots = [...(schedule[d] || [])].sort((a, b) => toMin(a.open) - toMin(b.open));
      const hit = slots.find((s) => i > 0 || toMin(s.open) > minutes);
      if (hit) nextOpening = { day: d, time: hit.open };
    }
  }

  return {
    hasSchedule: true,
    isOpenNow,
    localTimeLabel: `${EN_DAYS[day]} ${hhmm} (${tz})`,
    hoursText: (lang = 'en') => renderSchedule(schedule, tz, lang),
    nextOpening,
    agentsOnline: handoff && isOpenNow && onlineFlag,
  };
}
