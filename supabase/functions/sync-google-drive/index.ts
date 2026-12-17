import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import {
  GoogleDriveSyncRequestSchema,
  sanitizeDocumentContent,
  isAllowedDriveMimeType,
  MAX_DOCUMENT_CHAR_LENGTH,
} from "../_shared/validation.ts";
import { requireAdminAuth } from "../_shared/auth.ts";
import { parseTabularContent } from "../_shared/csv-parser.ts";
import { flattenRowToText } from "../_shared/chunking.ts";

type WidgetRecord = {
  id: string;
  google_drive_folder_id: string | null;
  widget_title?: string | null;
};

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
};

type SyncedFile = {
  id: string;
  name: string;
  status: 'synced' | 'skipped';
};

type SyncSummary = {
  widgetId: string;
  folderId: string;
  filesFetched: number;
  filesSynced: number;
  filesSkipped: number;
  syncedFiles: SyncedFile[];
  error?: string;
};

const GOOGLE_DRIVE_API_KEY = Deno.env.get("GOOGLE_DRIVE_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing Supabase credentials for sync-google-drive function");
}

if (!GOOGLE_DRIVE_API_KEY) {
  console.warn("GOOGLE_DRIVE_API_KEY is not set. Google Drive sync will fail until it is configured.");
}

const supabaseAdmin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

async function listDriveFiles(folderId: string): Promise<DriveFile[]> {
  if (!GOOGLE_DRIVE_API_KEY) {
    throw new Error("GOOGLE_DRIVE_API_KEY is not configured");
  }

  const files: DriveFile[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", `'${folderId}' in parents and trashed = false`);
    url.searchParams.set("fields", "files(id,name,mimeType,modifiedTime),nextPageToken");
    url.searchParams.set("supportsAllDrives", "true");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    url.searchParams.set("key", GOOGLE_DRIVE_API_KEY);
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }

    const response = await fetch(url);
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Drive files list failed (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    files.push(...(data.files ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return files;
}

async function fetchFileContent(file: DriveFile): Promise<string | null> {
  if (!GOOGLE_DRIVE_API_KEY) {
    throw new Error("GOOGLE_DRIVE_API_KEY is not configured");
  }

  const isGoogleDoc = file.mimeType?.startsWith("application/vnd.google-apps.");
  const baseUrl = "https://www.googleapis.com/drive/v3/files";
  const url = isGoogleDoc
    ? `${baseUrl}/${file.id}/export?mimeType=text/plain&key=${GOOGLE_DRIVE_API_KEY}`
    : `${baseUrl}/${file.id}?alt=media&key=${GOOGLE_DRIVE_API_KEY}`;

  const response = await fetch(url);
  if (!response.ok) {
    console.warn(`Failed to download file ${file.id} (${file.name}): ${response.status}`);
    return null;
  }

  return await response.text();
}

const MAX_DRIVE_FILE_NAME_LENGTH = 255;

const CSV_MIME_TYPES = [
  'text/csv',
  'text/tab-separated-values',
  'text/tsv',
  'application/csv',
  'application/vnd.google-apps.spreadsheet',
];

const CSV_FILE_EXTENSIONS = ['.csv', '.tsv'];

function isCsvFile(file: DriveFile): boolean {
  if (CSV_MIME_TYPES.some(m => file.mimeType?.startsWith(m))) return true;
  const lowerName = file.name.toLowerCase();
  return CSV_FILE_EXTENSIONS.some(ext => lowerName.endsWith(ext));
}

function sanitizeCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+@\-]/.test(trimmed)) {
    return "'" + trimmed.substring(0, 999);
  }
  return trimmed.substring(0, 1000);
}

async function syncCsvFileToCsvKnowledge(
  supabase: ReturnType<typeof createClient>,
  widgetId: string,
  fileName: string,
  content: string,
): Promise<{ rowCount: number }> {
  const parseOutcome = parseTabularContent(content);
  const { rows: allCsvRows, delimiter } = parseOutcome;

  console.log(`[sync-google-drive] CSV parse: delimiter=${delimiter === '\t' ? 'TAB' : delimiter}, strategy=${parseOutcome.strategy}, rows=${allCsvRows.length}`);

  if (allCsvRows.length <= 1) {
    console.warn(`[sync-google-drive] CSV has no data rows: ${fileName}`);
    return { rowCount: 0 };
  }

  const headers = allCsvRows[0].map((h: string) => h.trim());
  const rows: Record<string, string>[] = [];
  const MAX_ROWS = 20000;

  for (let i = 1; i < allCsvRows.length && rows.length < MAX_ROWS; i++) {
    const values = allCsvRows[i].map((v: string) => v.trim());
    if (values.every((v) => v === '')) continue;

    const normalizedValues = [...values];
    if (normalizedValues.length < headers.length) {
      while (normalizedValues.length < headers.length) normalizedValues.push('');
    } else if (normalizedValues.length > headers.length) {
      const overflowStart = headers.length - 1;
      normalizedValues[overflowStart] = normalizedValues.slice(overflowStart).join(delimiter);
      normalizedValues.length = headers.length;
    }

    const row: Record<string, string> = {};
    headers.forEach((header: string, index: number) => {
      row[header] = sanitizeCell(normalizedValues[index] ?? '');
    });
    rows.push(row);
  }

  // Delete existing CSV data for this file+widget before re-importing
  const { error: deleteError } = await supabase
    .from('csv_knowledge_data')
    .delete()
    .eq('widget_id', widgetId)
    .eq('file_name', fileName);

  if (deleteError) {
    console.error(`[sync-google-drive] Error deleting old CSV data for ${fileName}:`, deleteError);
  }

  // Insert rows in batches (embeddings deferred for large files)
  const INLINE_EMBEDDING_LIMIT = 200;
  const shouldEmbed = rows.length <= INLINE_EMBEDDING_LIMIT;
  const BATCH_SIZE = shouldEmbed ? 20 : 500;
  let insertedCount = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const insertData: Array<{
      widget_id: string;
      file_name: string;
      row_data: Record<string, string>;
      content_text: string;
      embedding: string | null;
    }> = [];

    for (const row of batch) {
      const contentText = flattenRowToText(row);
      let embedding: number[] | null = null;

      if (shouldEmbed && contentText.length > 10) {
        try {
          embedding = await generateEmbedding(contentText, null, null);
        } catch (e) {
          console.warn('[sync-google-drive] Embedding failed for CSV row:', e);
        }
      }

      insertData.push({
        widget_id: widgetId,
        file_name: fileName,
        row_data: row,
        content_text: contentText,
        embedding: embedding ? JSON.stringify(embedding) : null,
      });
    }

    const { error: insertError } = await supabase
      .from('csv_knowledge_data')
      .insert(insertData);

    if (insertError) {
      console.error(`[sync-google-drive] CSV batch insert error:`, insertError);
    } else {
      insertedCount += batch.length;
    }
  }

  console.log(`[sync-google-drive] CSV stored ${insertedCount}/${rows.length} rows for ${fileName} (embeddings: ${shouldEmbed ? 'inline' : 'deferred'})`);
  return { rowCount: insertedCount };
}

async function syncWidgetFolder(widget: WidgetRecord): Promise<SyncSummary> {
  const summary: SyncSummary = {
    widgetId: widget.id,
    folderId: widget.google_drive_folder_id || "",
    filesFetched: 0,
    filesSynced: 0,
    filesSkipped: 0,
    syncedFiles: [],
  };

  if (!supabaseAdmin) {
    summary.error = "Supabase client is not configured";
    return summary;
  }

  if (!widget.google_drive_folder_id) {
    summary.error = "Widget does not have google_drive_folder_id";
    return summary;
  }

  try {
    const files = await listDriveFiles(widget.google_drive_folder_id);
    summary.filesFetched = files.length;

    for (const file of files) {
      try {
        if (!isAllowedDriveMimeType(file.mimeType)) {
          console.warn(`[sync-google-drive] Skipping unsupported MIME type for ${file.name} (${file.mimeType})`);
          summary.filesSkipped += 1;
          summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
          continue;
        }

        const content = await fetchFileContent(file);
        if (!content || !content.trim()) {
          summary.filesSkipped += 1;
          summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
          continue;
        }

        // Route CSV/TSV files through the structured row-by-row parser
        if (isCsvFile(file)) {
          console.log(`[sync-google-drive] Detected CSV file: ${file.name}, parsing row-by-row into csv_knowledge_data`);
          const csvResult = await syncCsvFileToCsvKnowledge(
            supabaseAdmin,
            widget.id,
            file.name.slice(0, MAX_DRIVE_FILE_NAME_LENGTH),
            content,
          );
          if (csvResult.rowCount > 0) {
            summary.filesSynced += 1;
            summary.syncedFiles.push({ id: file.id, name: file.name, status: 'synced' });
          } else {
            summary.filesSkipped += 1;
            summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
          }
          continue;
        }

        // Non-CSV: store as knowledge document (existing behavior)
        const sanitizedContent = sanitizeDocumentContent(content);
        if (!sanitizedContent) {
          console.warn(`[sync-google-drive] Skipping empty sanitized content for ${file.name}`);
          summary.filesSkipped += 1;
          summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
          continue;
        }

        if (sanitizedContent.length > MAX_DOCUMENT_CHAR_LENGTH) {
          console.warn(`[sync-google-drive] Truncating oversized document ${file.name}`);
        }

        const truncatedContent = sanitizedContent.slice(0, MAX_DOCUMENT_CHAR_LENGTH);

        console.log(`[sync-google-drive] Generating embedding for: ${file.name}`);
        const embedding = await generateEmbedding(truncatedContent);
        
        const upsertData: Record<string, unknown> = {
          drive_file_id: file.id,
          file_name: file.name.slice(0, MAX_DRIVE_FILE_NAME_LENGTH),
          content: truncatedContent,
          widget_id: widget.id,
          source_type: 'google_drive',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        
        if (embedding) {
          upsertData.embedding = JSON.stringify(embedding);
          console.log(`[sync-google-drive] Embedding generated for: ${file.name}`);
        } else {
          console.warn(`[sync-google-drive] No embedding generated for: ${file.name}`);
        }
        
        const { error } = await supabaseAdmin
          .from('knowledge_documents')
          .upsert(upsertData, { onConflict: 'drive_file_id,widget_id' });

        if (error) {
          console.error(`Failed to upsert knowledge document for file ${file.id}`, error);
          summary.filesSkipped += 1;
          summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
          continue;
        }

        summary.filesSynced += 1;
        summary.syncedFiles.push({ id: file.id, name: file.name, status: 'synced' });
      } catch (fileError) {
        console.error(`Error processing file ${file.id}:`, fileError);
        summary.filesSkipped += 1;
        summary.syncedFiles.push({ id: file.id, name: file.name, status: 'skipped' });
      }
    }
  } catch (error) {
    summary.error = error instanceof Error ? error.message : 'Unknown error';
  }

  return summary;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (Drive sync is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `sync-google-drive:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Require admin authentication for Drive sync
  if (!supabaseAdmin) {
    return corsErrorResponse('Server configuration error', 500, adminCorsHeaders);
  }

  const authResult = await requireAdminAuth(req, {
    supabaseClient: supabaseAdmin,
    corsHeaders: adminCorsHeaders,
    logger: (message, context) => {
      console.warn('[sync-google-drive] Auth warning:', message, context);
    },
  });

  if ('response' in authResult) {
    return authResult.response;
  }

  const adminUser = authResult.user;
  console.log('[sync-google-drive] Authenticated admin (redacted)');

  if (req.method !== 'POST' && req.method !== 'GET') {
    return corsErrorResponse('Method not allowed', 405, adminCorsHeaders);
  }

  try {
    const widgetIdFromQuery = new URL(req.url).searchParams.get('widgetId');
    let widgetIdFromBody: string | null = null;

    if (req.method === 'POST') {
      const rawBody = await req.json().catch(() => ({}));
      const parsedBody = GoogleDriveSyncRequestSchema.safeParse(rawBody);
      if (!parsedBody.success) {
        console.warn('[sync-google-drive] Invalid POST body for widget filter (redacted)');
        return corsErrorResponse('Invalid payload', 400, adminCorsHeaders);
      }
      widgetIdFromBody = parsedBody.data.widgetId ?? null;
    }

    const widgetFilter = widgetIdFromBody || widgetIdFromQuery;

    if (!supabaseAdmin) {
      throw new Error('Supabase client is not configured');
    }

    const widgetsQuery = supabaseAdmin
      .from('widget_configurations')
      .select('id, google_drive_folder_id, widget_title')
      .eq('google_drive_connected', true)
      .not('google_drive_folder_id', 'is', null);

    if (widgetFilter) {
      widgetsQuery.eq('id', widgetFilter);
    }

    const { data: widgets, error: widgetsError } = await widgetsQuery;

    if (widgetsError) {
      throw widgetsError;
    }

    if (!widgets || widgets.length === 0) {
      return new Response(JSON.stringify({
        message: 'No widgets configured for Google Drive sync',
      }), { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } });
    }

    const summaries: SyncSummary[] = [];
    for (const widget of widgets) {
      const summary = await syncWidgetFolder(widget as WidgetRecord);
      summaries.push(summary);
      
      // Update last synced timestamp for this widget
      if (!summary.error && summary.filesSynced > 0) {
        await supabaseAdmin
          .from('widget_configurations')
          .update({ google_drive_last_synced_at: new Date().toISOString() })
          .eq('id', widget.id);
      }
    }

    const totalFiles = summaries.reduce((acc, curr) => acc + curr.filesSynced, 0);

    return new Response(JSON.stringify({
      message: 'Google Drive sync completed',
      widgetsProcessed: summaries.length,
      totalFilesSynced: totalFiles,
      summaries,
    }), {
      headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('[sync-google-drive] Error:', error);
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Unknown error',
    }), {
      status: 500,
      headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
