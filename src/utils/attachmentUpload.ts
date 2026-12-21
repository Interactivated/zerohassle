/**
 * Uploads a chat or ticket attachment through the backend, which checks who
 * is calling (the visitor's signed session or a signed-in team member) and
 * validates the file before storing it. The browser never writes to file
 * storage directly.
 */
import type { FunctionInvokeOptions } from '@supabase/supabase-js';

/** Keep in sync with the backend (`widget-upload-attachment/validation.ts`). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export type AttachmentTarget = { conversationId: string } | { ticketId: string };

export interface UploadedAttachment {
  /** Storage path, saved with the message. */
  path: string;
  /** Temporary link for showing the file right away. */
  signedUrl: string;
}

type InvokeResult = { data: unknown; error: unknown };
export type InvokeFunction = (name: string, options?: FunctionInvokeOptions) => Promise<InvokeResult>;

/** Reads the backend's own explanation ("This file type is not allowed") from a failed call. */
async function describeFailure(error: unknown): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body: unknown = await context.clone().json();
      const message = (body as { error?: unknown } | null)?.error;
      if (typeof message === 'string' && message) return message;
    } catch { /* not JSON: use the generic message */ }
  }
  return 'Failed to upload file';
}

/**
 * The backend builds the temporary link with its own address, which a browser
 * cannot always reach (for example behind a proxy). Point the link at the
 * address this app uses for the backend, keeping the storage path and token.
 */
export function rebaseSignedUrl(signedUrl: string, backendUrl: string | null | undefined): string {
  const marker = '/storage/v1/';
  const at = signedUrl.indexOf(marker);
  if (!backendUrl || at === -1) return signedUrl;
  return backendUrl.replace(/\/+$/, '') + signedUrl.slice(at);
}

export async function uploadAttachment(
  file: File,
  target: AttachmentTarget,
  invoke: InvokeFunction,
  backendUrl?: string | null,
): Promise<UploadedAttachment> {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('File size must be less than 10MB');

  const form = new FormData();
  form.append('file', file, file.name);
  if ('conversationId' in target) form.append('conversationId', target.conversationId);
  else form.append('ticketId', target.ticketId);

  const { data, error } = await invoke('widget-upload-attachment', { body: form });
  if (error) throw new Error(await describeFailure(error));

  const result = data as Partial<UploadedAttachment> | null;
  if (!result?.path || !result.signedUrl) throw new Error('Failed to upload file');
  return { path: result.path, signedUrl: rebaseSignedUrl(result.signedUrl, backendUrl) };
}
