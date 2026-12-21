/**
 * widget-upload-attachment
 *
 * Stores a chat or ticket attachment in the private `chat-attachments` bucket.
 * Website visitors are anonymous, so they cannot be given direct upload rights
 * on the bucket; this function checks who is calling and uploads for them.
 *
 * Request: multipart/form-data with `file` and either `conversationId` or `ticketId`.
 * Callers: the conversation's / ticket's own visitor (signed session token),
 * a signed-in member of the widget's team, or another edge function.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimits, getClientIP, RATE_LIMIT_PRESETS } from "../_shared/cors.ts";
import { authorizeConversationCaller } from "../_shared/conversation-access.ts";
import { authorizeTicketCaller } from "../_shared/ticket-access.ts";
import type { SupabaseDatabaseClient } from "../_shared/auth.ts";
import { errorMessage } from "../_shared/errors.ts";
import { attachmentPath, isUuid, MAX_ATTACHMENT_BYTES, validateAttachment } from "./validation.ts";

const BUCKET = "chat-attachments";
const SIGNED_URL_SECONDS = 86400;
/** Uploads per verified conversation or ticket. */
const PER_TARGET_LIMIT = { maxRequests: 10, windowSeconds: 60 };

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPreflightRequest(widgetCorsHeaders);
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    // Refuse oversized bodies before reading them (small allowance for the form envelope).
    const declaredLength = Number(req.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_ATTACHMENT_BYTES + 64 * 1024) return json({ error: "File size must be less than 10MB" }, 413);

    const ipLimited = enforceRateLimits(
      [{ key: `widget-upload-attachment:ip:${getClientIP(req)}`, config: RATE_LIMIT_PRESETS.STANDARD }],
      widgetCorsHeaders,
    );
    if (ipLimited) return ipLimited;

    let form: FormData;
    try { form = await req.formData(); } catch { return json({ error: "Expected a file upload" }, 400); }

    const file = form.get("file");
    const conversationId = form.get("conversationId");
    const ticketId = form.get("ticketId");
    if (!(file instanceof File)) return json({ error: "Missing file" }, 400);
    if (isUuid(conversationId) === isUuid(ticketId)) {
      return json({ error: "Provide either conversationId or ticketId" }, 400);
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const db = supabase as unknown as SupabaseDatabaseClient;

    // Who is calling? Nothing is stored before this passes.
    let target: { conversationId: string } | { ticketId: string };
    if (isUuid(conversationId)) {
      const caller = await authorizeConversationCaller(req, db, conversationId);
      if (!caller.allowed) return json({ error: "Unauthorized" }, 403);
      target = { conversationId };
    } else {
      const id = ticketId as string;
      const { data: ticket } = await supabase
        .from("support_tickets")
        .select("widget_id, visitor_session_id, visitor_email")
        .eq("id", id)
        .maybeSingle();
      if (!ticket) return json({ error: "Unauthorized" }, 403);
      const caller = await authorizeTicketCaller(req, db, ticket);
      if (!caller.allowed) return json({ error: "Unauthorized" }, 403);
      target = { ticketId: id };
    }

    const targetKey = "conversationId" in target ? target.conversationId : target.ticketId;
    const limited = enforceRateLimits(
      [{ key: `widget-upload-attachment:target:${targetKey}`, config: PER_TARGET_LIMIT }],
      widgetCorsHeaders,
    );
    if (limited) return limited;

    const check = validateAttachment({ name: file.name, type: file.type, size: file.size });
    if (!check.ok) return json({ error: check.error }, 400);

    const path = attachmentPath(target, check.extension);
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(path, await file.arrayBuffer(), { contentType: check.contentType, upsert: false });
    if (uploadError) {
      console.error("[widget-upload-attachment] upload failed:", uploadError.message);
      return json({ error: "Upload failed" }, 500);
    }

    const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
    if (signError || !signed?.signedUrl) {
      console.error("[widget-upload-attachment] signing failed:", signError?.message);
      return json({ error: "Upload failed" }, 500);
    }

    return json({ path, signedUrl: signed.signedUrl, name: file.name.slice(0, 255), type: check.contentType, size: file.size }, 200);
  } catch (error) {
    console.error("[widget-upload-attachment] error:", errorMessage(error));
    return json({ error: "Upload failed" }, 500);
  }
});
