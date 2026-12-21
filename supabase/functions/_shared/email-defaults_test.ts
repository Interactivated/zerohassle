import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bareAddress, contactEmail, defaultFrom, defaultFromEmail, supportEmail } from "./email-defaults.ts";

const VARS = ["DEFAULT_FROM_EMAIL", "SUPPORT_EMAIL", "CONTACT_EMAIL", "CONTACT_RECIPIENT_EMAIL"];
function withEnv(values: Record<string, string>, fn: () => void) {
  const saved = VARS.map((v) => [v, Deno.env.get(v)] as const);
  for (const v of VARS) Deno.env.delete(v);
  for (const [k, v] of Object.entries(values)) Deno.env.set(k, v);
  try { fn(); } finally {
    for (const [k, v] of saved) { if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); }
  }
}

Deno.test("unset settings fall back to example.com placeholders", () => {
  withEnv({}, () => {
    assertEquals(defaultFromEmail(), "noreply@example.com");
    assertEquals(supportEmail(), "support@example.com");
    assertEquals(contactEmail(), "contact@example.com");
    assertEquals(defaultFrom("Acme Support"), "Acme Support <noreply@example.com>");
  });
});

Deno.test("configured addresses are used, with or without a display name", () => {
  withEnv({ DEFAULT_FROM_EMAIL: "Acme <hello@acme.test>", SUPPORT_EMAIL: " help@acme.test ", CONTACT_EMAIL: "info@acme.test" }, () => {
    assertEquals(defaultFrom("Acme Support"), "Acme Support <hello@acme.test>");
    assertEquals(supportEmail(), "help@acme.test");
    assertEquals(contactEmail(), "info@acme.test");
  });
});

Deno.test("CONTACT_RECIPIENT_EMAIL wins over CONTACT_EMAIL; invalid values are ignored", () => {
  withEnv({ CONTACT_RECIPIENT_EMAIL: "form@acme.test", CONTACT_EMAIL: "info@acme.test", SUPPORT_EMAIL: "not-an-address" }, () => {
    assertEquals(contactEmail(), "form@acme.test");
    assertEquals(supportEmail(), "support@example.com");
  });
  assertEquals(bareAddress("a b@c.d"), null);
});
