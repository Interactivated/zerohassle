/**
 * Reads a message from anything that can be thrown. `catch` values are
 * `unknown`: besides Error instances, the database client throws plain
 * objects with a `message` field.
 */
export function errorMessage(error: unknown, fallback = ""): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

/** Reads one field (for example `code` or `status`) from a thrown value. */
export function errorField(error: unknown, field: string): unknown {
  return error && typeof error === "object" ? (error as Record<string, unknown>)[field] : undefined;
}
