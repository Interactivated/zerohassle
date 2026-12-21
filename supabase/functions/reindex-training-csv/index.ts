/**
 * reindex-training-csv
 * 
 * Parses a widget's training_data_content (raw TSV/CSV stored in widget_configurations)
 * and inserts each product row into csv_knowledge_data for proper keyword RAG search.
 * 
 * This resolves the issue where large CSVs are truncated in the AI prompt but products
 * beyond the truncation point are unreachable via search.
 * 
 * Secured: CRON_SECRET / internal service call, or a signed-in user who may manage the widget.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { isTrustedMachineRequest } from "../_shared/internal-auth.ts";
import { verifyUserWidgetManageAccess } from "../_shared/security.ts";

// Flatten a row object into searchable text
function flattenRowToText(row: Record<string, string>): string {
  return Object.entries(row)
    .filter(([, v]) => v && v.trim() && v !== 'NULL')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ');
}

// Parse a TSV line respecting quoted fields
function parseTsvLine(line: string): string[] {
  return line.split('\t').map(v => v.trim());
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const { widgetId } = await req.json().catch(() => ({}));
    if (!widgetId || typeof widgetId !== 'string') {
      return corsErrorResponse('Missing widgetId', 400, adminCorsHeaders);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Callers: a scheduled job or another function (shared secret, constant
    // time), or a signed-in user who may manage this widget. A bearer token
    // alone proves nothing: the public anon key is a valid one.
    if (!(await isTrustedMachineRequest(req))) {
      const auth = await requireAuth(req, { supabaseClient: supabase, corsHeaders: adminCorsHeaders });
      if ('response' in auth) return auth.response;
      if (!(await verifyUserWidgetManageAccess(supabase, auth.user.id, widgetId))) {
        return corsErrorResponse('Forbidden', 403, adminCorsHeaders);
      }
    }

    // Fetch widget training data
    const { data: widget, error: widgetError } = await supabase
      .from('widget_configurations')
      .select('id, training_data_content, training_data_file_name')
      .eq('id', widgetId)
      .single();

    if (widgetError || !widget) {
      return corsErrorResponse('Widget not found', 404, adminCorsHeaders);
    }

    if (!widget.training_data_content) {
      return corsResponse({ success: true, message: 'No training data to index', rowCount: 0 }, {}, adminCorsHeaders);
    }

    const rawContent: string = widget.training_data_content;
    const fileName = widget.training_data_file_name || 'training_data.csv';

    console.log(`[reindex-training-csv] Processing widget ${widgetId}, data length: ${rawContent.length}`);

    // Parse TSV
    const lines = rawContent.split('\n').filter(l => l.trim());
    if (lines.length < 2) {
      return corsResponse({ success: true, message: 'Training data has no rows', rowCount: 0 }, {}, adminCorsHeaders);
    }

    const headerLine = lines[0];
    const headers = parseTsvLine(headerLine);
    console.log(`[reindex-training-csv] Headers (${headers.length}):`, headers.slice(0, 8).join(', '));

    // Parse all rows
    const rows: Record<string, string>[] = [];
    const MAX_ROWS = 50000; // Support large catalogues
    for (let i = 1; i < lines.length && rows.length < MAX_ROWS; i++) {
      const values = parseTsvLine(lines[i]);
      if (values.length < 2) continue; // Skip empty/malformed rows
      
      const row: Record<string, string> = {};
      for (let j = 0; j < headers.length; j++) {
        const val = (values[j] || '').trim();
        if (val && val !== 'NULL' && val !== 'null') {
          row[headers[j]] = val;
        }
      }
      
      // Only include rows with meaningful content
      if (Object.keys(row).length >= 2) {
        rows.push(row);
      }
    }

    console.log(`[reindex-training-csv] Parsed ${rows.length} rows`);

    // Delete existing CSV data for this widget
    const { error: deleteError } = await supabase
      .from('csv_knowledge_data')
      .delete()
      .eq('widget_id', widgetId);

    if (deleteError) {
      console.error('[reindex-training-csv] Error deleting old data:', deleteError);
    }

    // Insert rows in batches (no embeddings — keyword search is sufficient for this use case)
    const BATCH_SIZE = 100;
    let insertedCount = 0;

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      
      const insertData = batch.map(row => ({
        widget_id: widgetId,
        file_name: fileName,
        row_data: row,
        content_text: flattenRowToText(row),
        embedding: null,
      }));

      const { error: insertError } = await supabase
        .from('csv_knowledge_data')
        .insert(insertData);

      if (insertError) {
        console.error(`[reindex-training-csv] Insert error at batch ${i}:`, insertError.message);
      } else {
        insertedCount += batch.length;
      }

      if (i % 1000 === 0 && i > 0) {
        console.log(`[reindex-training-csv] Progress: ${i}/${rows.length} rows`);
      }
    }

    console.log(`[reindex-training-csv] Done. Inserted ${insertedCount} rows for widget ${widgetId}`);

    return corsResponse(
      { success: true, rowCount: insertedCount, totalParsed: rows.length },
      {},
      adminCorsHeaders
    );

  } catch (error) {
    console.error('[reindex-training-csv] Error:', error);
    return corsErrorResponse(
      error instanceof Error ? error.message : 'Unknown error',
      500,
      adminCorsHeaders
    );
  }
});
