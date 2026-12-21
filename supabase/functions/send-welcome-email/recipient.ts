/**
 * Who a welcome email may be sent to. A signed-in user can only trigger the
 * email for their own account address; another edge function or a platform
 * administrator may name any recipient.
 */
export type WelcomeRecipient = { ok: true; email: string } | { ok: false; status: 400 | 403; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function resolveWelcomeRecipient(input: {
  requested: unknown;
  userEmail?: string | null;
  privileged: boolean;
}): WelcomeRecipient {
  const requested = typeof input.requested === "string" ? input.requested.trim().toLowerCase() : "";
  const own = (input.userEmail ?? "").trim().toLowerCase();

  if (input.privileged) {
    const target = requested || own;
    if (!target || target.length > 254 || !EMAIL.test(target)) return { ok: false, status: 400, error: "A valid email address is required" };
    return { ok: true, email: target };
  }

  if (!own) return { ok: false, status: 403, error: "Your account has no email address" };
  if (requested && requested !== own) {
    return { ok: false, status: 403, error: "A welcome email can only be sent to your own account address" };
  }
  return { ok: true, email: own };
}
