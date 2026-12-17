/**
 * Utilities for generating signed URLs for secure attachment access
 */

import { supabase } from "@/integrations/supabase/client";
import { getSessionHeaders } from "./visitorSession";

interface SignedUrlOptions {
  storagePath: string;
  conversationId?: string;
  ticketId?: string;
}

/**
 * Gets a signed URL for an attachment, handling both authenticated and visitor access
 */
export async function getSignedAttachmentUrl(options: SignedUrlOptions): Promise<string | null> {
  const { storagePath, conversationId, ticketId } = options;
  
  try {
    // Get session headers for visitor authentication
    const sessionHeaders = await getSessionHeaders();
    
    // Get auth headers if user is logged in
    const { data: { session } } = await supabase.auth.getSession();
    const authHeaders: Record<string, string> = {};
    if (session?.access_token) {
      authHeaders['Authorization'] = `Bearer ${session.access_token}`;
    }

    const { data, error } = await supabase.functions.invoke('get-signed-attachment-url', {
      headers: {
        ...sessionHeaders,
        ...authHeaders,
      },
      body: {
        storagePath,
        conversationId,
        ticketId,
      },
    });

    if (error) {
      console.error('[getSignedAttachmentUrl] Error:', error);
      return null;
    }

    return data?.signedUrl || null;
  } catch (error) {
    console.error('[getSignedAttachmentUrl] Exception:', error);
    return null;
  }
}

/**
 * Extracts the storage path from a public Supabase storage URL
 * Used during migration from public to signed URLs
 */
export function extractStoragePathFromUrl(publicUrl: string): string | null {
  try {
    // Public URLs look like: https://xxx.supabase.co/storage/v1/object/public/chat-attachments/path/to/file.ext
    const match = publicUrl.match(/\/storage\/v1\/object\/public\/chat-attachments\/(.+)$/);
    if (match) {
      return match[1];
    }
    
    // Also handle signed URLs: https://xxx.supabase.co/storage/v1/object/sign/chat-attachments/path/to/file.ext?token=...
    const signedMatch = publicUrl.match(/\/storage\/v1\/object\/sign\/chat-attachments\/([^?]+)/);
    if (signedMatch) {
      return signedMatch[1];
    }
    
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks if a URL is a signed URL (has a token parameter)
 */
export function isSignedUrl(url: string): boolean {
  try {
    return url.includes('/object/sign/') && url.includes('token=');
  } catch {
    return false;
  }
}
