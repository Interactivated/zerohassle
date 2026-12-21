import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { enforceRateLimits } from "../_shared/rate-limit.ts";
import { normalizeTicketEmail, ticketRateLimitRules, TICKET_LIMITS } from "./limits.ts";

const base = { ip: "203.0.113.7", internal: false, sessionId: "sess-a", userId: null, email: "a@example.com", widgetId: "w1" };
const keys = (i: typeof base) => ticketRateLimitRules(i).map((r) => r.key).filter(Boolean);

Deno.test("visitor tickets are limited per address, session, mailbox and widget", () => {
  assertEquals(keys(base), [
    "create-support-ticket:ip:203.0.113.7",
    "create-support-ticket:session:sess-a",
    "create-support-ticket:email:a@example.com",
    "create-support-ticket:widget:w1",
  ]);
});

Deno.test("calls from another function skip the shared network address only", () => {
  const k = keys({ ...base, internal: true });
  assertEquals(k.some((x) => x!.includes(":ip:")), false);
  assertEquals(k.some((x) => x!.includes(":session:")), true);
});

Deno.test("team members are limited per user, not per widget", () => {
  const k = keys({ ...base, sessionId: null, userId: "u1" } as unknown as typeof base);
  assertEquals(k.includes("create-support-ticket:user:u1"), true);
  assertEquals(k.some((x) => x!.includes(":widget:")), false);
});

Deno.test("a mailbox stops receiving ticket emails after the hourly limit, whatever session is used", () => {
  const email = "flood-target@example.com";
  const attempt = (n: number) => enforceRateLimits(
    ticketRateLimitRules({ ...base, ip: null, sessionId: `rotating-${n}`, email, widgetId: null } as unknown as typeof base), {},
  );
  for (let i = 0; i < TICKET_LIMITS.email.maxRequests; i++) assertEquals(attempt(i), null);
  assertEquals(attempt(99)?.status, 429);
});

Deno.test("ticket email addresses are normalised or refused", () => {
  assertEquals(normalizeTicketEmail("  Visitor@Example.COM "), "visitor@example.com");
  assertEquals(normalizeTicketEmail("not-an-email"), null);
  assertEquals(normalizeTicketEmail("a@b.c\nbcc: x@y.z"), null);
  assertEquals(normalizeTicketEmail(42), null);
});

Deno.test("saved tickets count towards the session, mailbox and widget ceilings", async () => {
  const { reachedStoredTicketLimit, escapeLikePattern } = await import("./limits.ts");
  const input = { sessionId: "sess-a", userId: null, email: "a@example.com", widgetId: "w1" };
  const counter = (counts: Record<string, number>) => (q: { column: string }) => Promise.resolve(counts[q.column] ?? 0);

  assertEquals(await reachedStoredTicketLimit(input, counter({ visitor_session_id: 4, visitor_email: 4, widget_id: 59 })), null);
  assertEquals(await reachedStoredTicketLimit(input, counter({ visitor_session_id: 5 })), "session");
  assertEquals(await reachedStoredTicketLimit(input, counter({ visitor_email: 5 })), "email");
  assertEquals(await reachedStoredTicketLimit(input, counter({ widget_id: 60 })), "widget");
  // A team member is not held back by visitor traffic on the widget.
  assertEquals(await reachedStoredTicketLimit({ ...input, sessionId: null, userId: "u1", email: null }, counter({ widget_id: 500 })), null);

  // The window is passed to the query: one hour for mailboxes.
  const seen: string[] = [];
  await reachedStoredTicketLimit({ sessionId: null, userId: null, email: "a@example.com", widgetId: null },
    (q) => { seen.push(q.sinceIso); return Promise.resolve(0); }, Date.UTC(2026, 0, 1, 12));
  assertEquals(seen, ["2026-01-01T11:00:00.000Z"]);

  assertEquals(escapeLikePattern("a_b%c@example.com"), "a\\_b\\%c@example.com");
});
