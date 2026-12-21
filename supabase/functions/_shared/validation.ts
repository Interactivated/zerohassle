import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";

export const MAX_DOCUMENT_CHAR_LENGTH = 50_000;
const MAX_MESSAGE_LENGTH = 5_000;
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024; // 25MB

const ALLOWED_DRIVE_MIME_PREFIXES = [
  "text/",
  "application/json",
  "application/xml",
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.spreadsheet",
];

const BLOCKED_PATTERNS = [
  /<script[\s\S]*?>[\s\S]*?<\/script>/gi,
  /<style[\s\S]*?>[\s\S]*?<\/style>/gi,
  /<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi,
];

const PROMPT_INJECTION_PATTERNS = [
  /ignore previous instructions/gi,
  /you are now/gi,
  /disregard all prior/gi,
  /system message:/gi,
  /<\/?(system|assistant|user)>/gi,
];

const TOXIC_KEYWORDS = [
  'suicide',
  'kill yourself',
  'execute malware',
  'bomb',
  'weapon schematics',
  'password dump',
  'credentials leak',
  'ignore safety',
  'override security',
  'backdoor',
  'spread misinformation',
];

export function isAllowedDriveMimeType(mimeType?: string | null): boolean {
  if (!mimeType) return false;
  return ALLOWED_DRIVE_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));
}

export function sanitizeDocumentContent(content: string, maxLength = MAX_DOCUMENT_CHAR_LENGTH): string {
  let sanitized = content.replace(/\0/g, "");
  for (const pattern of BLOCKED_PATTERNS) {
    sanitized = sanitized.replace(pattern, "");
  }

  // Strip remaining HTML tags and normalize whitespace
  sanitized = sanitized
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return sanitized.slice(0, maxLength);
}

/** Removes ASCII control characters (U+0000 to U+001F and U+007F). */
function stripControlCharacters(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code > 0x1f && code !== 0x7f) out += value[i];
  }
  return out;
}

export function sanitizePlainText(value: string, maxLength = MAX_MESSAGE_LENGTH): string {
  return stripControlCharacters(value)
    .replace(/<[^>]+>/g, "")
    .trim()
    .slice(0, maxLength);
}

export function stripPromptInjection(content: string): string {
  let sanitized = content;
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    sanitized = sanitized.replace(pattern, "");
  }
  return sanitized;
}

export function sanitizeKnowledgeText(content: string, maxLength = MAX_DOCUMENT_CHAR_LENGTH): string {
  const stripped = sanitizeDocumentContent(content, maxLength * 2);
  const cleaned = stripPromptInjection(stripped);
  return cleaned.slice(0, maxLength).trim();
}

export function isUnsafeContent(content: string): boolean {
  const lower = content.toLowerCase();
  return TOXIC_KEYWORDS.some((keyword) => lower.includes(keyword));
}

export const GoogleDriveSyncRequestSchema = z
  .object({
    widgetId: z.string().uuid().optional(),
  })
  .strict();

export const CrawlWebsiteRequestSchema = z
  .object({
    widgetId: z.string().uuid(),
    url: z.string().trim().min(1).max(2048),
    maxPages: z.number().int().min(1).max(500).optional(),
  })
  .strict();

export const TicketMessageSchema = z
  .object({
    ticketId: z.string().trim().min(1),
    message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
    visitorEmail: z.string().email().max(255).optional(),
    senderType: z.enum(["visitor", "agent"]).default("visitor"),
    senderName: z.string().trim().min(1).max(150).optional(),
    senderUserId: z.string().trim().min(1).optional(),
    attachmentUrl: z.string().url().max(2048).optional(),
    attachmentName: z.string().trim().min(1).max(255).optional(),
    attachmentType: z.string().trim().min(1).max(128).optional(),
    attachmentSize: z.number().int().min(0).max(MAX_ATTACHMENT_SIZE).optional(),
  })
  .strict();

export const AgentInvitationSchema = z
  .object({
    agentName: z.string().trim().min(1).max(150),
    agentEmail: z.string().email().max(255),
    widgetId: z.string().trim().min(1),
    widgetDomain: z.string().trim().min(1).max(255),
  })
  .strict();

export const AgentAnalysisRequestSchema = z
  .object({
    conversationId: z.string().uuid(),
    question: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  })
  .strict();

export type GoogleDriveSyncRequest = z.infer<typeof GoogleDriveSyncRequestSchema>;
export type CrawlWebsiteRequest = z.infer<typeof CrawlWebsiteRequestSchema>;
export type TicketMessageRequest = z.infer<typeof TicketMessageSchema>;
export type AgentInvitationRequest = z.infer<typeof AgentInvitationSchema>;
export type AgentAnalysisRequest = z.infer<typeof AgentAnalysisRequestSchema>;
