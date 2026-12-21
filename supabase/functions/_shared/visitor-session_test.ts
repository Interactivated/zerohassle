import { assert, assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  isLegacyClientSessionId,
  isServerMintedSessionId,
  mintVisitorSessionId,
  signVisitorSession,
  validateVisitorSession,
  verifySignedToken,
} from "./visitor-session.ts";
import { getClaimedClientIP, getClientIP } from "./rate-limit.ts";
import { generateOTP } from "./otp.ts";
import { isSafeHostname } from "./security.ts";

const SECRET = "visitor-secret-0123456789abcdef";

Deno.test("server-minted session IDs are unique and recognisable", () => {
  const a = mintVisitorSessionId();
  const b = mintVisitorSessionId();
  assertNotEquals(a, b);
  assert(isServerMintedSessionId(a));
  assertEquals(isLegacyClientSessionId(a), false);
});

Deno.test("legacy client IDs must have the old uuid-fingerprint shape", () => {
  assert(isLegacyClientSessionId("3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f-1x2y3z"));
  assert(isLegacyClientSessionId("3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f"));
  assertEquals(isLegacyClientSessionId("admin"), false);
  assertEquals(isLegacyClientSessionId("3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f.sig"), false);
  assertEquals(isLegacyClientSessionId(42), false);
});

Deno.test("only tokens signed with the server secret are accepted", async () => {
  const id = mintVisitorSessionId();
  const token = `${id}.${await signVisitorSession(id, SECRET)}`;
  assertEquals(await verifySignedToken(token, SECRET), id);
  assertEquals(await verifySignedToken(`${id}.deadbeef`, SECRET), null);
  assertEquals(await verifySignedToken(token, "another-secret-0123456789"), null);
  assertEquals(await verifySignedToken(id, SECRET), null);
});

Deno.test("an unsigned x-visitor-session-id header is never a valid session", async () => {
  Deno.env.set("VISITOR_SESSION_SECRET", SECRET);
  const id = mintVisitorSessionId();
  const unsigned = new Request("https://example.test", { headers: { "x-visitor-session-id": id } });
  assertEquals(await validateVisitorSession(unsigned), null);
  const signed = new Request("https://example.test", {
    headers: { "x-visitor-session-token": `${id}.${await signVisitorSession(id, SECRET)}` },
  });
  assertEquals(await validateVisitorSession(signed), id);
});

Deno.test("client IP ignores the caller-supplied x-forwarded-for entry", () => {
  Deno.env.delete("TRUSTED_IP_HEADER");
  Deno.env.delete("TRUSTED_PROXY_HOPS");
  const spoofed = new Request("https://example.test", {
    headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.7", "cf-connecting-ip": "203.0.113.7" },
  });
  assertEquals(getClientIP(spoofed), "203.0.113.7");
  assertEquals(getClaimedClientIP(spoofed), "1.1.1.1");

  const noCdn = new Request("https://example.test", { headers: { "x-forwarded-for": "1.1.1.1, 9.9.9.9, 198.51.100.4" } });
  assertEquals(getClientIP(noCdn), "198.51.100.4");

  assertEquals(getClientIP(new Request("https://example.test")), "unknown");
  assertEquals(getClientIP(new Request("https://example.test", { headers: { "x-forwarded-for": "not-an-ip" } })), "unknown");
});

Deno.test("one-time codes are 6 digits from 100000 to 999999", () => {
  for (let i = 0; i < 2000; i++) {
    const code = generateOTP();
    assert(/^[1-9]\d{5}$/.test(code), code);
  }
});

Deno.test("hostnames with filter syntax are not safe", () => {
  assert(isSafeHostname("shop.example.com"));
  assert(isSafeHostname("localhost:8080"));
  for (const bad of ["a.com,enabled.eq.false", "a.com)", "{a,b}", "a_b.com", "a%.com", "a b.com", "", null]) {
    assertEquals(isSafeHostname(bad), false, String(bad));
  }
});

import { authorizeSocketSubscription } from "./visitor-session.ts";

Deno.test("live updates: a sent token must belong to the conversation owner", async () => {
  const owner = mintVisitorSessionId();
  const other = mintVisitorSessionId();
  const tokenFor = async (id: string) => `${id}.${await signVisitorSession(id, SECRET)}`;
  const strict = { secret: SECRET, legacyCompat: false };
  const compat = { secret: SECRET, legacyCompat: true };

  assertEquals(await authorizeSocketSubscription(await tokenFor(owner), owner, strict), true);
  assertEquals(await authorizeSocketSubscription(await tokenFor(other), owner, strict), false);
  assertEquals(await authorizeSocketSubscription(`${owner}.forged`, owner, strict), false);
  // A wrong token is refused even while older bundles are still tolerated.
  assertEquals(await authorizeSocketSubscription(await tokenFor(other), owner, compat), false);
  // No token: refused in strict mode, tolerated only for older bundles.
  assertEquals(await authorizeSocketSubscription(undefined, owner, strict), false);
  assertEquals(await authorizeSocketSubscription(undefined, owner, compat), true);
});
