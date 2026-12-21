import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveWelcomeRecipient } from "./recipient.ts";

Deno.test("a signed-in user can only send the welcome email to their own address", () => {
  assertEquals(resolveWelcomeRecipient({ requested: "Me@Example.com", userEmail: "me@example.com", privileged: false }), { ok: true, email: "me@example.com" });
  assertEquals(resolveWelcomeRecipient({ requested: undefined, userEmail: "me@example.com", privileged: false }), { ok: true, email: "me@example.com" });
  const other = resolveWelcomeRecipient({ requested: "victim@example.org", userEmail: "me@example.com", privileged: false });
  assertEquals(other.ok, false);
  assertEquals(!other.ok && other.status, 403);
  assertEquals(resolveWelcomeRecipient({ requested: "x@example.org", userEmail: null, privileged: false }).ok, false);
});

Deno.test("internal callers and admins may name the recipient, which must be a valid address", () => {
  assertEquals(resolveWelcomeRecipient({ requested: "new@example.org", userEmail: "admin@example.com", privileged: true }), { ok: true, email: "new@example.org" });
  const bad = resolveWelcomeRecipient({ requested: "nope", privileged: true });
  assertEquals(!bad.ok && bad.status, 400);
});
