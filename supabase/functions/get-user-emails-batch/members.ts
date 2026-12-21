// Which user ids a non-admin caller may look up: only the people who belong
// to the widget they are authorised for (its owner, support agents and
// assigned users). Everything else is dropped before any email is read.
import { table, type DbClient } from "../_shared/types.ts";

export const MAX_USER_IDS = 1000;

/** Keeps well-formed, de-duplicated ids only. */
export function normalizeUserIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > MAX_USER_IDS) return null;
  const ids = input.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64);
  return [...new Set(ids)];
}

export async function widgetMemberIds(client: Pick<DbClient, "from">, widgetId: string): Promise<Set<string>> {
  const members = new Set<string>();
  const [owner, agents, assigned] = await Promise.all([
    table(client, "widget_configurations").select("owner_user_id").eq("id", widgetId).maybeSingle(),
    table(client, "support_agents").select("user_id").eq("widget_id", widgetId),
    table(client, "user_widget_assignments").select("user_id").eq("widget_id", widgetId),
  ]);
  const ownerId = (owner.data as { owner_user_id?: string | null } | null)?.owner_user_id;
  if (ownerId) members.add(ownerId);
  for (const row of [...((agents.data as { user_id?: string | null }[] | null) ?? []), ...((assigned.data as { user_id?: string | null }[] | null) ?? [])]) {
    if (row.user_id) members.add(row.user_id);
  }
  return members;
}

export function restrictToMembers(userIds: string[], members: Set<string>): string[] {
  return userIds.filter((id) => members.has(id));
}
