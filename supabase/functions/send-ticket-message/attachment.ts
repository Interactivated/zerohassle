/**
 * A ticket attachment link must point at this ticket's folder in the private
 * chat-attachments bucket of THIS backend; any other link (for example a
 * phishing page, or a look-alike path on another host) is refused before it
 * is stored or placed in an email.
 */
function backendOrigin(supabaseUrl: string | undefined): string | null {
  try { return supabaseUrl ? new URL(supabaseUrl).origin : null; } catch { return null; }
}

export function isTicketAttachmentUrl(
  url: string,
  ticketId: string,
  supabaseUrl: string | undefined = Deno.env.get("SUPABASE_URL"),
): boolean {
  const expectedOrigin = backendOrigin(supabaseUrl);
  if (!expectedOrigin) return false; // backend address unknown: refuse rather than guess
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  if (parsed.origin !== expectedOrigin) return false;
  let path: string;
  try { path = decodeURIComponent(parsed.pathname); } catch { return false; }
  return path.startsWith("/storage/v1/object/") && path.includes(`/chat-attachments/ticket-${ticketId}/`) && !path.includes("..");
}
