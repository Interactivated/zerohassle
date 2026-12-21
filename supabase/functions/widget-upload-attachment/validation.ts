// Upload rules for chat and ticket attachments. They mirror the settings of
// the private `chat-attachments` bucket; the stored file type comes from this
// table, never from what the browser claims.
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

export type AttachmentCheck =
  | { ok: true; extension: string; contentType: string }
  | { ok: false; error: string };

export function validateAttachment(file: { name: string; type: string; size: number }): AttachmentCheck {
  if (!file.size) return { ok: false, error: "The file is empty" };
  if (file.size > MAX_ATTACHMENT_BYTES) return { ok: false, error: "File size must be less than 10MB" };

  const match = /\.([a-z0-9]{1,5})$/i.exec(file.name.trim());
  const extension = match ? match[1].toLowerCase() : "";
  const contentType = TYPE_BY_EXTENSION[extension];
  if (!contentType) return { ok: false, error: "This file type is not allowed" };

  // The browser's own label, when it sends one, must agree with the extension.
  const claimed = file.type.split(";")[0].trim().toLowerCase();
  if (claimed && claimed !== "application/octet-stream" && claimed !== contentType) {
    return { ok: false, error: "This file type is not allowed" };
  }
  return { ok: true, extension, contentType };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Folder layout the rest of the app expects: `<conversationId>/…` or `ticket-<ticketId>/…`. */
export function attachmentPath(target: { conversationId: string } | { ticketId: string }, extension: string, now = Date.now()): string {
  const folder = "conversationId" in target ? target.conversationId : `ticket-${target.ticketId}`;
  const random = crypto.randomUUID().slice(0, 8);
  return `${folder}/${now}-${random}.${extension}`;
}
