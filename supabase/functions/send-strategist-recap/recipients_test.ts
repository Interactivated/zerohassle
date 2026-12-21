import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { resolveRecapRecipient, resolveRecapSender } from "./recipients.ts";

Deno.test("recap recipient: tenant lead address, then the secret, then the admin address", () => {
  assertEquals(resolveRecapRecipient({ lead_recipient_email: "lead@t.example", admin_email: "admin@t.example" }, "ops@x.example"), "lead@t.example");
  assertEquals(resolveRecapRecipient({ lead_recipient_email: null, admin_email: "admin@t.example" }, "ops@x.example"), "ops@x.example");
  assertEquals(resolveRecapRecipient({ lead_recipient_email: null, admin_email: "admin@t.example" }, ""), "admin@t.example");
  assertEquals(resolveRecapRecipient(null, " ops@x.example "), "ops@x.example");
  assertEquals(resolveRecapRecipient({ lead_recipient_email: "not-an-email" }, undefined), null);
});

Deno.test("recap sender falls back to a generic address", () => {
  assertEquals(resolveRecapSender("Team <team@x.example>"), "Team <team@x.example>");
  assertEquals(resolveRecapSender(""), "Strategist Recap <noreply@zerohassle.ai>");
});
