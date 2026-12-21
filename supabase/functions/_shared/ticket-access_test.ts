import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { authorizeTicketCaller, mayActAsAgent } from "./ticket-access.ts";
import { signVisitorSession } from "./visitor-session.ts";
import type { SupabaseDatabaseClient } from "./auth.ts";

const SECRET = "visitor-secret-0123456789abcdef";
const SERVICE = "service-role-key-0123456789abcdef";
const ANON = "anon-public-key-0123456789abcdef";
const OWNER = "3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f-sabcdef0123456789";
const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d-s0123456789abcdef";
const WIDGET = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

Deno.env.set("VISITOR_SESSION_SECRET", SECRET);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", SERVICE);
Deno.env.set("SUPABASE_ANON_KEY", ANON);

const ticket = { widget_id: WIDGET, visitor_session_id: OWNER, visitor_email: "Visitor@Example.com" };

/** Fake backend: `users` maps bearer tokens to user ids, `rows` lists tables that return a row. */
function fakeClient(users: Record<string, string>, rows: string[]): SupabaseDatabaseClient {
  return {
    auth: {
      getUser: (token: string) =>
        Promise.resolve(users[token]
          ? { data: { user: { id: users[token] } }, error: null }
          : { data: { user: null }, error: { message: "invalid" } }),
    },
    from: (name: string) => {
      const q = {
        select: () => q, eq: () => q, gt: () => q, limit: () => q,
        maybeSingle: () => Promise.resolve({ data: rows.includes(name) ? { id: "x" } : null, error: null }),
      };
      return q;
    },
  } as unknown as SupabaseDatabaseClient;
}

async function request(opts: { bearer?: string; session?: string } = {}) {
  const headers: Record<string, string> = {};
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  if (opts.session) headers["x-visitor-session-token"] = `${opts.session}.${await signVisitorSession(opts.session, SECRET)}`;
  return new Request("https://example.test/fn", { method: "POST", headers });
}

Deno.test("the public anon key alone gets no ticket access", async () => {
  const caller = await authorizeTicketCaller(await request({ bearer: ANON }), fakeClient({}, []), ticket);
  assertEquals(caller.allowed, false);
});

Deno.test("another edge function (service role key) is trusted", async () => {
  const caller = await authorizeTicketCaller(await request({ bearer: SERVICE }), fakeClient({}, []), ticket);
  assertEquals(caller, { allowed: true, via: "internal" });
});

Deno.test("a signed-in user needs access to the ticket's widget", async () => {
  const users = { "user-jwt": "user-1" };
  const outsider = await authorizeTicketCaller(await request({ bearer: "user-jwt" }), fakeClient(users, []), ticket);
  assertEquals(outsider.allowed, false);
  const agent = await authorizeTicketCaller(await request({ bearer: "user-jwt" }), fakeClient(users, ["support_agents"]), ticket);
  assertEquals(agent, { allowed: true, via: "user", userId: "user-1" });
});

Deno.test("only the visitor session that created the ticket may use it", async () => {
  const owner = await authorizeTicketCaller(await request({ bearer: ANON, session: OWNER }), fakeClient({}, []), ticket);
  assertEquals(owner, { allowed: true, via: "visitor", sessionId: OWNER });
  const other = await authorizeTicketCaller(await request({ bearer: ANON, session: OTHER }), fakeClient({}, []), ticket);
  assertEquals(other.allowed, false);
});

Deno.test("an unsigned session id header is ignored", async () => {
  const req = new Request("https://example.test/fn", { method: "POST", headers: { "x-visitor-session-id": OWNER } });
  assertEquals((await authorizeTicketCaller(req, fakeClient({}, []), ticket)).allowed, false);
});

Deno.test("a recently verified one-time code for the ticket's email grants access", async () => {
  const caller = await authorizeTicketCaller(await request({ bearer: ANON }), fakeClient({}, ["ticket_access_otps"]), ticket);
  assertEquals(caller, { allowed: true, via: "otp" });
});

Deno.test("visitors can never write as an agent", () => {
  assertEquals(mayActAsAgent({ allowed: true, via: "visitor", sessionId: OWNER }), false);
  assertEquals(mayActAsAgent({ allowed: true, via: "otp" }), false);
  assertEquals(mayActAsAgent({ allowed: false, reason: "x" }), false);
  assertEquals(mayActAsAgent({ allowed: true, via: "user", userId: "u" }), true);
  assertEquals(mayActAsAgent({ allowed: true, via: "internal" }), true);
});
