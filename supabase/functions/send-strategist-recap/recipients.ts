// Who receives the pre-call recap, and which sender it uses. Nothing is
// hard-coded: the tenant's lead recipient wins, then the installation's
// STRATEGIST_RECAP_TO secret, then the widget's admin address.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (value: string | null | undefined) => (value ?? "").trim();

export function resolveRecapRecipient(
  widget: { lead_recipient_email?: string | null; admin_email?: string | null } | null,
  installationDefault: string | null | undefined,
): string | null {
  for (const candidate of [widget?.lead_recipient_email, installationDefault, widget?.admin_email]) {
    const value = clean(candidate);
    if (EMAIL.test(value)) return value;
  }
  return null;
}

/** Default sender used when the tenant has no sender of its own. */
export function resolveRecapSender(configured: string | null | undefined): string {
  return clean(configured) || "Strategist Recap <noreply@zerohassle.ai>";
}
