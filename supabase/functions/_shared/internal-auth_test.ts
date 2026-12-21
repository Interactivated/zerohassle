import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isInternalServiceRequest,
  requireCronOrAdmin,
  timingSafeEqual,
  verifyCronSecret,
} from "./internal-auth.ts";

const SECRET = "cron-secret-0123456789abcdef";
const ANON = "anon-public-key-0123456789abcdef";
const SERVICE = "service-role-key-0123456789abcdef";

function setEnv(values: Record<string, string | null>) {
  for (const [k, v] of Object.entries(values)) {
    if (v === null) Deno.env.delete(k); else Deno.env.set(k, v);
  }
}

const req = (headers: Record<string, string> = {}) =>
  new Request("https://example.test/fn", { method: "POST", headers });

// A client that says every token is invalid: nobody is an admin.
const noUserClient = {
  auth: { getUser: () => Promise.resolve({ data: { user: null }, error: { message: "invalid" } }) },
  from: () => ({}),
};

Deno.test("timingSafeEqual compares values, including different lengths", async () => {
  assertEquals(await timingSafeEqual("abc", "abc"), true);
  assertEquals(await timingSafeEqual("abc", "abd"), false);
  assertEquals(await timingSafeEqual("abc", "abcd"), false);
});

Deno.test("cron secret is accepted in x-cron-secret or as bearer token", async () => {
  setEnv({ CRON_SECRET: SECRET, SUPABASE_ANON_KEY: ANON });
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": SECRET })), true);
  assertEquals(await verifyCronSecret(req({ authorization: `Bearer ${SECRET}` })), true);
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": SECRET + "x" })), false);
});

Deno.test("empty tokens and the anon key are never accepted", async () => {
  setEnv({ CRON_SECRET: SECRET, SUPABASE_ANON_KEY: ANON });
  assertEquals(await verifyCronSecret(req()), false);
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": "" })), false);
  assertEquals(await verifyCronSecret(req({ authorization: `Bearer ${ANON}` })), false);
});

Deno.test("an unset, short or anon-key CRON_SECRET matches nothing", async () => {
  setEnv({ CRON_SECRET: null, SUPABASE_ANON_KEY: ANON });
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": "" })), false);
  assertEquals(await verifyCronSecret(req({ authorization: "Bearer " })), false);
  setEnv({ CRON_SECRET: "short" });
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": "short" })), false);
  setEnv({ CRON_SECRET: ANON });
  assertEquals(await verifyCronSecret(req({ "x-cron-secret": ANON })), false);
});

Deno.test("internal calls need the service role key or the internal secret", async () => {
  setEnv({ SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_ANON_KEY: ANON, INTERNAL_SERVICE_SECRET: null });
  assertEquals(await isInternalServiceRequest(req({ authorization: `Bearer ${SERVICE}` })), true);
  assertEquals(await isInternalServiceRequest(req({ authorization: `Bearer ${ANON}` })), false);
  assertEquals(await isInternalServiceRequest(req({ "x-internal-secret": "" })), false);
  assertEquals(await isInternalServiceRequest(req()), false);
});

Deno.test("requireCronOrAdmin rejects anonymous and anon-key callers with 401", async () => {
  setEnv({ CRON_SECRET: SECRET, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
  const none = await requireCronOrAdmin(req(), noUserClient);
  assertEquals("response" in none && none.response.status, 401);
  const anon = await requireCronOrAdmin(req({ authorization: `Bearer ${ANON}` }), noUserClient);
  assertEquals("response" in anon && anon.response.status, 401);
  const ok = await requireCronOrAdmin(req({ "x-cron-secret": SECRET }), noUserClient);
  assertEquals("via" in ok && ok.via, "cron");
});

Deno.test("internalAuthHeaders carries the secret only when one is configured", async () => {
  const { internalAuthHeaders } = await import("./internal-auth.ts");
  setEnv({ INTERNAL_SERVICE_SECRET: "internal-secret-0123456789abcdef" });
  assertEquals(internalAuthHeaders(), { "x-internal-secret": "internal-secret-0123456789abcdef" });
  setEnv({ INTERNAL_SERVICE_SECRET: "short" });
  assertEquals(internalAuthHeaders(), {});
  setEnv({ INTERNAL_SERVICE_SECRET: null });
  assertEquals(internalAuthHeaders(), {});
});
