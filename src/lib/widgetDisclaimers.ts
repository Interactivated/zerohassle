/**
 * Standard end-user disclaimers for the ZeroHassle chat widget.
 *
 * Required by the Terms & Conditions (sections 11 and 11A) and the
 * Mental Health Safe Use Addendum (section 4 – Mandatory User Disclosure).
 *
 * Recommended placement:
 *  - DISCLAIMER_DEFAULT: shown as a one-line notice above or below the
 *    widget input, OR as the first system message in a new conversation.
 *  - DISCLAIMER_MENTAL_HEALTH: opt-in for customers operating mental
 *    health / wellbeing platforms. Must be persistently visible (not
 *    only in the welcome message) and shown before user interaction.
 */

export const DISCLAIMER_DEFAULT =
  "This is an AI assistant. It may provide inaccurate or incomplete information. It is not a medical or mental health professional. Do not rely on it for diagnosis, treatment, or emergencies. If you are in crisis, please contact a qualified professional or emergency service.";

export const DISCLAIMER_MENTAL_HEALTH =
  "You are chatting with an AI assistant, not a licensed professional. Responses are generated automatically and may be inaccurate. This service does not provide medical or mental health advice. If you are experiencing distress or a crisis, please seek help from a qualified professional or contact local emergency services.";

export type WidgetDisclaimerVariant = "default" | "mental_health";

export const getWidgetDisclaimer = (variant: WidgetDisclaimerVariant = "default"): string =>
  variant === "mental_health" ? DISCLAIMER_MENTAL_HEALTH : DISCLAIMER_DEFAULT;
