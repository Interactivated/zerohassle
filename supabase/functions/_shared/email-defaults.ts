/**
 * Installation-wide email addresses.
 *
 * A widget's own settings (lead recipient, admin email, sender) always win;
 * these are the fallbacks used when a widget has none. They come from function
 * secrets, and the built-in values are placeholders on `example.com` that
 * cannot deliver mail: anyone running their own installation must set
 * DEFAULT_FROM_EMAIL, SUPPORT_EMAIL and CONTACT_EMAIL.
 */

/** Placeholder values. Mail to or from these never arrives. */
export const PLACEHOLDER_FROM_EMAIL = "noreply@example.com";
export const PLACEHOLDER_SUPPORT_EMAIL = "support@example.com";
export const PLACEHOLDER_CONTACT_EMAIL = "contact@example.com";

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const warned = new Set<string>();

/** Accepts `addr@host` or `Name <addr@host>` and returns the bare address. */
export function bareAddress(value: string | undefined | null): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const match = /<([^>]+)>/.exec(raw);
  const addr = (match ? match[1] : raw).trim();
  return EMAIL_RE.test(addr) ? addr : null;
}

function fromEnv(names: string[], placeholder: string): string {
  for (const name of names) {
    const addr = bareAddress(Deno.env.get(name));
    if (addr) return addr;
  }
  if (!warned.has(names[0])) {
    warned.add(names[0]);
    console.warn(`[email-defaults] ${names[0]} is not set; using the placeholder ${placeholder}, which cannot deliver mail.`);
  }
  return placeholder;
}

/** Sender address used when a widget has no sender of its own. */
export function defaultFromEmail(): string {
  return fromEnv(["DEFAULT_FROM_EMAIL"], PLACEHOLDER_FROM_EMAIL);
}

/** `Display Name <sender address>` built on the default sender address. */
export function defaultFrom(displayName: string): string {
  return `${displayName} <${defaultFromEmail()}>`;
}

/** Recipient for leads and support requests when a widget has none configured. */
export function supportEmail(): string {
  return fromEnv(["SUPPORT_EMAIL"], PLACEHOLDER_SUPPORT_EMAIL);
}

/** Recipient for the site's contact form and internal operational alerts. */
export function contactEmail(): string {
  return fromEnv(["CONTACT_RECIPIENT_EMAIL", "CONTACT_EMAIL"], PLACEHOLDER_CONTACT_EMAIL);
}
