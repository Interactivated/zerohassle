import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeUserIds, restrictToMembers, widgetMemberIds } from "./members.ts";
import type { DbClient } from "../_shared/types.ts";

const rows: Record<string, unknown> = {
  widget_configurations: { owner_user_id: "owner" },
  support_agents: [{ user_id: "agent" }, { user_id: null }],
  user_widget_assignments: [{ user_id: "assigned" }],
};
const client = {
  from: (name: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: () => Promise.resolve({ data: rows[name], error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows[name], error: null }).then(resolve),
    };
    return q;
  },
} as unknown as DbClient;

Deno.test("widget members are the owner, its agents and its assigned users", async () => {
  assertEquals([...(await widgetMemberIds(client, "w"))].sort(), ["agent", "assigned", "owner"]);
});

Deno.test("ids outside the widget are dropped for non-admin callers", async () => {
  const members = await widgetMemberIds(client, "w");
  assertEquals(restrictToMembers(["owner", "stranger", "agent"], members), ["owner", "agent"]);
  assertEquals(restrictToMembers(["stranger"], members), []);
});

Deno.test("user id lists must be arrays of plain ids", () => {
  assertEquals(normalizeUserIds("owner"), null);
  assertEquals(normalizeUserIds(["a", "a", 5, "", null]), ["a"]);
  assertEquals(normalizeUserIds(new Array(1001).fill("a")), null);
});
