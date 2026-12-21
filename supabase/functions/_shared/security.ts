import { table, type DbClient } from "./types.ts";

export function normalizeDomain(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  return trimmed
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .split(":")[0];
}

/** Check if two domains are equivalent, accounting for Lovable preview variants */
export function domainsMatch(a: string | null, b: string | null): boolean {
  if (!a || !b) return true; // null means "skip check"
  if (a === b) return true;

  const toCanonical = (d: string): string => {
    // id-preview--<uuid>.lovable.app  →  <uuid>
    const lovableApp = d.match(/^id-preview--([a-f0-9-]+)\.lovable\.app$/);
    if (lovableApp) return lovableApp[1];
    // <uuid>.lovableproject.com  →  <uuid>
    const lovableProject = d.match(/^([a-f0-9-]+)\.lovableproject\.com$/);
    if (lovableProject) return lovableProject[1];
    return d;
  };

  return toCanonical(a) === toCanonical(b);
}

export function extractRequestDomain(req: Request): string | null {
  const explicit = req.headers.get("x-widget-domain");
  const fallback = req.headers.get("origin") || req.headers.get("referer");
  return normalizeDomain(explicit || fallback);
}

export type AccessClient = Pick<DbClient, "from">;

async function rowExists(
  client: AccessClient,
  tableName: string,
  filters: Record<string, string>,
): Promise<boolean> {
  let query = table(client, tableName).select("id");
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  const { data } = await query.maybeSingle();
  return Boolean(data);
}

/**
 * Hostnames (optionally with a port) that are safe to place inside a
 * PostgREST filter string: no commas, parentheses, braces, quotes, wildcards
 * or whitespace, so a request domain can never add extra filter clauses.
 */
export function isSafeHostname(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 255
    && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i.test(value);
}

/**
 * Who may change a widget's settings and knowledge: its owner, a user the
 * owner assigned to it, or a platform administrator. Support agents are not
 * included (they answer chats but do not manage the widget).
 */
export async function verifyUserWidgetManageAccess(
  client: AccessClient,
  userId: string,
  widgetId: string,
): Promise<boolean> {
  if (await rowExists(client, "widget_configurations", { id: widgetId, owner_user_id: userId })) return true;
  if (await rowExists(client, "user_widget_assignments", { widget_id: widgetId, user_id: userId })) return true;
  return rowExists(client, "user_roles", { user_id: userId, role: "admin" });
}

export async function verifyUserWidgetAccess(
  client: AccessClient,
  userId: string,
  widgetId: string
): Promise<boolean> {
  if (await rowExists(client, "widget_configurations", { id: widgetId, owner_user_id: userId })) return true;
  if (await rowExists(client, "support_agents", { widget_id: widgetId, user_id: userId })) return true;
  if (await rowExists(client, "user_widget_assignments", { widget_id: widgetId, user_id: userId })) return true;
  return rowExists(client, "user_roles", { user_id: userId, role: "admin" });
}

/** True when the user holds the platform administrator role. */
export function isPlatformAdmin(client: AccessClient, userId: string): Promise<boolean> {
  return rowExists(client, "user_roles", { user_id: userId, role: "admin" });
}

/**
 * Of the given widgets, returns the ones this user may NOT work on.
 * Each widget is checked once. Used before reading data that spans several
 * rows (for example a selection of conversations) so one foreign row is
 * enough to refuse the whole request.
 */
export async function findInaccessibleWidgets(
  client: AccessClient,
  userId: string,
  widgetIds: Iterable<string | null | undefined>,
): Promise<string[]> {
  const denied: string[] = [];
  for (const widgetId of new Set(widgetIds)) {
    if (!widgetId) continue;
    if (!(await verifyUserWidgetAccess(client, userId, widgetId))) denied.push(widgetId);
  }
  return denied;
}
