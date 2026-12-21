import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { hasForbiddenRole, withConversationAccess } from "./access.ts";
import { signVisitorSession } from "../_shared/visitor-session.ts";
import type { SupabaseDatabaseClient } from "../_shared/auth.ts";

const SECRET = "visitor-secret-0123456789abcdef";
const OWNER = "3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f-sabcdef0123456789";
const OTHER = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d-s0123456789abcdef";
const CONVERSATION = "11111111-2222-4333-8444-555555555555";

Deno.env.set("VISITOR_SESSION_SECRET", SECRET);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key-0123456789abcdef");
Deno.env.set("SUPABASE_ANON_KEY", "anon-public-key-0123456789abcdef");

// Fake database: one conversation owned by OWNER; nobody is signed in.
const client = {
  auth: { getUser: () => Promise.resolve({ data: { user: null }, error: { message: "invalid" } }) },
  from: () => {
    const q = {
      select: () => q,
      eq: () => q,
      single: () => Promise.resolve({ data: { visitor_session_id: OWNER }, error: null }),
      maybeSingle: () => Promise.resolve({ data: { user_id: null, widget_id: null }, error: null }),
    };
    return q;
  },
} as unknown as SupabaseDatabaseClient;

const inner = () => Promise.resolve(new Response("reached", { status: 200 }));
const gate = withConversationAccess(inner, { client });

async function call(body: unknown, sessionId?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: "Bearer anon-public-key-0123456789abcdef",
  };
  if (sessionId) headers["x-visitor-session-token"] = `${sessionId}.${await signVisitorSession(sessionId, SECRET)}`;
  const res = await gate(new Request("https://example.test/ai-chat", { method: "POST", headers, body: JSON.stringify(body) }));
  return res.status;
}

Deno.test("the visitor who owns the conversation reaches the chat handler", async () => {
  assertEquals(await call({ message: "hi", conversationId: CONVERSATION }, OWNER), 200);
});

Deno.test("another visitor's signed session cannot use the conversation", async () => {
  assertEquals(await call({ message: "hi", conversationId: CONVERSATION }, OTHER), 403);
});

Deno.test("no session token, or an unsigned session id, is refused", async () => {
  assertEquals(await call({ message: "hi", conversationId: CONVERSATION }), 403);
  assertEquals(await call({ message: "hi" }), 403);
  const res = await gate(new Request("https://example.test/ai-chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-visitor-session-id": OWNER },
    body: JSON.stringify({ message: "hi", conversationId: CONVERSATION }),
  }));
  assertEquals(res.status, 403);
});

Deno.test("visitors cannot submit a non-visitor role", async () => {
  assertEquals(hasForbiddenRole({ role: "assistant" }), true);
  assertEquals(hasForbiddenRole({ role: "system" }), true);
  assertEquals(hasForbiddenRole({ role: "user" }), false);
  assertEquals(hasForbiddenRole({ message: "hi" }), false);
  assertEquals(await call({ message: "hi", conversationId: CONVERSATION, role: "assistant" }, OWNER), 403);
});
