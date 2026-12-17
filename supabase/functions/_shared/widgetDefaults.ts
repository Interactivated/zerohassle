// Localized defaults for widget user-facing strings.
// Used by get-widget-config (greeting, welcome, quick-help tiles) and ai-chat
// (language reminder) to keep the language baseline consistent everywhere.

export const LANG_NAMES: Record<string, string> = {
  en: 'English',
  nl: 'Dutch',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  pl: 'Polish',
  sv: 'Swedish',
  da: 'Danish',
  no: 'Norwegian',
  fi: 'Finnish',
  ja: 'Japanese',
  zh: 'Chinese',
  ko: 'Korean',
  ar: 'Arabic',
  hi: 'Hindi',
  ru: 'Russian',
  tr: 'Turkish',
  uk: 'Ukrainian',
  cs: 'Czech',
  ro: 'Romanian',
  hu: 'Hungarian',
  el: 'Greek',
  th: 'Thai',
  vi: 'Vietnamese',
  id: 'Indonesian',
  ms: 'Malay',
};

export function langName(code?: string | null): string {
  if (!code) return 'English';
  return LANG_NAMES[code] || LANG_NAMES[code.toLowerCase()] || 'English';
}

// Localized defaults. Only `en` and `nl` are filled in; other codes fall back to en.
type UiStrings = {
  inputPlaceholder: string;
  inputUploading: string;
  inputListening: string;
};

type Localized = {
  greeting: string;
  welcomeMessage: string;
  tiles: Record<string, { label: string; prompt: string }>;
  ui: UiStrings;
};

// Tile IDs match the canonical default quick_help_tiles seeded in the DB.
const TILE_IDS = [
  'ai-assistant',
  'create-ticket',
  'fetch-history',
  'support-hours',
  'pricing',
  'troubleshooting',
  'product-search',
] as const;

const LOCALIZED: Record<string, Localized> = {
  en: {
    greeting: 'Hi! How can we help you today?',
    welcomeMessage: 'Hi! How can we help you today?',
    tiles: {
      'ai-assistant': { label: 'Talk with AI assistant', prompt: 'Hello! I would like to chat with the AI assistant.' },
      'create-ticket': { label: 'Create a ticket', prompt: 'I would like to create a support ticket for my issue.' },
      'fetch-history': { label: 'Fetch my tickets & chat history', prompt: 'Can you help me find my previous tickets and chat history?' },
      'support-hours': { label: 'Human support working hours', prompt: 'What are the human support working hours? I would like to know when agents are available.' },
      'pricing': { label: 'Pricing', prompt: 'Can you tell me about the pricing options?' },
      'troubleshooting': { label: 'Troubleshooting help', prompt: 'I need help troubleshooting an issue.' },
      'product-search': { label: 'Product search', prompt: 'I am looking for a specific product. Can you help me search?' },
    },
    ui: {
      inputPlaceholder: 'Type your message...',
      inputUploading: 'Uploading...',
      inputListening: 'Listening...',
    },
  },
  nl: {
    greeting: 'Ik kan helpen met productinformatie en vragen over onze winkel.',
    welcomeMessage: 'Hoi! Hoe kunnen we je vandaag helpen?',
    tiles: {
      'ai-assistant': { label: 'Praat met de AI-assistent', prompt: 'Hoi! Ik wil graag chatten met de AI-assistent.' },
      'create-ticket': { label: 'Een ticket aanmaken', prompt: 'Ik wil graag een supportticket aanmaken voor mijn vraag.' },
      'fetch-history': { label: 'Mijn tickets & chatgeschiedenis ophalen', prompt: 'Kun je mijn eerdere tickets en chatgeschiedenis voor mij vinden?' },
      'support-hours': { label: 'Openingstijden klantenservice', prompt: 'Wat zijn de openingstijden van de klantenservice? Ik wil graag weten wanneer medewerkers beschikbaar zijn.' },
      'pricing': { label: 'Prijzen', prompt: 'Kun je me iets vertellen over de prijzen?' },
      'troubleshooting': { label: 'Hulp bij problemen', prompt: 'Ik heb hulp nodig bij het oplossen van een probleem.' },
      'product-search': { label: 'Product zoeken', prompt: 'Ik ben op zoek naar een specifiek product. Kun je me helpen zoeken?' },
    },
    ui: {
      inputPlaceholder: 'Typ je bericht...',
      inputUploading: 'Uploaden...',
      inputListening: 'Aan het luisteren...',
    },
  },
};

export function localizedUiStrings(code?: string | null): UiStrings {
  const c = (code || 'en').toLowerCase();
  return (LOCALIZED[c] || LOCALIZED.en).ui;
}

export function localizedGreeting(code?: string | null): string {
  const c = (code || 'en').toLowerCase();
  return (LOCALIZED[c] || LOCALIZED.en).greeting;
}

export function localizedWelcome(code?: string | null): string {
  const c = (code || 'en').toLowerCase();
  return (LOCALIZED[c] || LOCALIZED.en).welcomeMessage;
}

// English defaults as seeded in the DB column default. Used to detect "owner
// never touched the tiles" so we can safely auto-translate. If the JSON differs
// in any tile label/prompt, we leave it alone.
const CANONICAL_EN_TILES: Record<string, { label: string; prompt: string }> = LOCALIZED.en.tiles;

export function tilesAreSystemDefault(
  tiles: Array<{ id: string; label: string; prompt: string }> | null | undefined,
): boolean {
  if (!Array.isArray(tiles) || tiles.length === 0) return false;
  for (const t of tiles) {
    const canon = CANONICAL_EN_TILES[t.id];
    if (!canon) return false; // unknown tile id = customized
    if (canon.label !== t.label || canon.prompt !== t.prompt) return false;
  }
  return true;
}

export function localizeTiles<T extends { id: string; label: string; prompt: string }>(
  tiles: T[],
  code?: string | null,
): T[] {
  const c = (code || 'en').toLowerCase();
  const pack = (LOCALIZED[c] || LOCALIZED.en).tiles;
  return tiles.map((t) => {
    const tr = pack[t.id];
    return tr ? { ...t, label: tr.label, prompt: tr.prompt } : t;
  });
}
