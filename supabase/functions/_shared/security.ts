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

export async function verifyUserWidgetAccess(
  client: any,
  userId: string,
  widgetId: string
): Promise<boolean> {
  const { data: ownerMatch } = await client
    .from("widget_configurations")
    .select("id")
    .eq("id", widgetId)
    .eq("owner_user_id", userId)
    .maybeSingle();
  if (ownerMatch) return true;

  const { data: agentMatch } = await client
    .from("support_agents")
    .select("id")
    .eq("widget_id", widgetId)
    .eq("user_id", userId)
    .maybeSingle();
  if (agentMatch) return true;

  const { data: assignmentMatch } = await client
    .from("user_widget_assignments")
    .select("id")
    .eq("widget_id", widgetId)
    .eq("user_id", userId)
    .maybeSingle();
  if (assignmentMatch) return true;

  const { data: adminMatch } = await client
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();

  return Boolean(adminMatch);
}
