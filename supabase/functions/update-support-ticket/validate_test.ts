import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isUuid, validateTicketUpdate } from "./validate.ts";

Deno.test("ticket ids must be UUIDs", () => {
  assertEquals(isUuid("11111111-2222-4333-8444-555555555555"), true);
  assertEquals(isUuid("1 or 1=1"), false);
  assertEquals(isUuid(undefined), false);
});

Deno.test("only known statuses, priorities and text notes are accepted", () => {
  assertEquals(validateTicketUpdate({ status: "resolved", priority: "urgent", notes: "called back" }), null);
  assertEquals(validateTicketUpdate({ notes: "" }), null);
  assertEquals(validateTicketUpdate({ status: "deleted" }), "Invalid status");
  assertEquals(validateTicketUpdate({ priority: "p0" }), "Invalid priority");
  assertEquals(validateTicketUpdate({ notes: { a: 1 } }) !== null, true);
  assertEquals(validateTicketUpdate({ notes: "x".repeat(10_001) }) !== null, true);
});
