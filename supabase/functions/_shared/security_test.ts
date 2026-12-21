import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { findInaccessibleWidgets, isPlatformAdmin, type AccessClient } from "./security.ts";

/** Fake backend: `rows` lists "table|column=value&column=value" combinations that exist. */
function fakeClient(rows: string[], calls: string[] = []): AccessClient {
  return {
    from: (name: string) => {
      const filters: string[] = [];
      const q = {
        select: () => q,
        eq: (column: string, value: string) => { filters.push(`${column}=${value}`); return q; },
        maybeSingle: () => {
          const key = `${name}|${filters.sort().join("&")}`;
          calls.push(key);
          return Promise.resolve({ data: rows.includes(key) ? { id: "x" } : null, error: null });
        },
      };
      return q;
    },
  };
}

const USER = "user-1";

Deno.test("a user of one tenant cannot reach another tenant's widget", async () => {
  const client = fakeClient([
    `widget_configurations|id=mine&owner_user_id=${USER}`,
    `support_agents|user_id=${USER}&widget_id=agent-of`,
    `user_widget_assignments|user_id=${USER}&widget_id=assigned`,
  ]);
  assertEquals(await findInaccessibleWidgets(client, USER, ["mine", "agent-of", "assigned"]), []);
  assertEquals(await findInaccessibleWidgets(client, USER, ["mine", "theirs", "mine", null, "theirs"]), ["theirs"]);
});

Deno.test("each widget is checked once and admins reach every widget", async () => {
  const calls: string[] = [];
  const admin = fakeClient([`user_roles|role=admin&user_id=${USER}`], calls);
  assertEquals(await findInaccessibleWidgets(admin, USER, ["a", "a", "b"]), []);
  assertEquals(calls.filter((c) => c.startsWith("widget_configurations|")).length, 2);
  assertEquals(await isPlatformAdmin(admin, USER), true);
  assertEquals(await isPlatformAdmin(fakeClient([]), USER), false);
});
