/** Input checks for a ticket update. The values mirror the database enums. */
export const TICKET_STATUSES = ["open", "in_progress", "resolved", "closed"] as const;
export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const MAX_NOTES_LENGTH = 10_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** Returns a message for the first invalid field, or null when the update is acceptable. */
export function validateTicketUpdate(input: { status?: unknown; priority?: unknown; notes?: unknown }): string | null {
  const { status, priority, notes } = input;
  if (status !== undefined && status !== null && status !== "" && !(TICKET_STATUSES as readonly unknown[]).includes(status)) {
    return "Invalid status";
  }
  if (priority !== undefined && priority !== null && priority !== "" && !(TICKET_PRIORITIES as readonly unknown[]).includes(priority)) {
    return "Invalid priority";
  }
  if (notes !== undefined && notes !== null && (typeof notes !== "string" || notes.length > MAX_NOTES_LENGTH)) {
    return "Notes must be text of at most 10000 characters";
  }
  return null;
}
