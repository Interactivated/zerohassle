import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import { flattenRowToText } from "../_shared/chunking.ts";
import { parseTabularContent } from "../_shared/csv-parser.ts";
import { requireAuth } from "../_shared/auth.ts";
import { verifyUserWidgetManageAccess } from "../_shared/security.ts";

// Sanitize cell value to prevent CSV formula injection attacks
function sanitizeCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+@-]/.test(trimmed)) {
    return "'" + trimmed.substring(0, 999);
  }
  return trimmed.substring(0, 1000);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const { csvContent, widgetId, fileName, append } = await req.json();

    console.log('Parsing CSV for widget:', widgetId, 'file:', fileName, 'append:', !!append);

    if (!csvContent || !widgetId || !fileName) {
      throw new Error('Missing required fields: csvContent, widgetId, or fileName');
    }

    // This function writes with the service role, so the caller must be a
    // signed-in user who manages this widget (owner, assigned user or admin).
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );
    const authResult = await requireAuth(req, { supabaseClient, corsHeaders: adminCorsHeaders });
    if ('response' in authResult) return authResult.response;
    if (typeof widgetId !== 'string' || !(await verifyUserWidgetManageAccess(supabaseClient, authResult.user.id, widgetId))) {
      return new Response(
        JSON.stringify({ error: 'You do not have access to this widget' }),
        { status: 403, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate file size (5MB limit per chunk)
    const MAX_FILE_SIZE = 5 * 1024 * 1024;
    if (csvContent.length > MAX_FILE_SIZE) {
      throw new Error('CSV content too large. Maximum size per chunk: 5MB');
    }

    // Parse CSV/TSV content
    const parseOutcome = parseTabularContent(csvContent);
    const { rows: allCsvRows, delimiter } = parseOutcome;

    console.log(
      `Detected delimiter: ${delimiter === '\t' ? 'TAB' : delimiter}, strategy: ${parseOutcome.strategy}, rows: ${allCsvRows.length}`
    );

    if (allCsvRows.length === 0) {
      throw new Error('CSV chunk is empty');
    }

    const headers = allCsvRows[0].map((h: string) => h.trim());
    const rows: Record<string, string>[] = [];
    const MAX_ROWS = 20000;
    let normalizedRows = 0;

    for (let i = 1; i < allCsvRows.length && rows.length < MAX_ROWS; i++) {
      const values = allCsvRows[i].map((v: string) => v.trim());
      if (values.every((v) => v === '')) continue;

      const normalizedValues = [...values];
      if (normalizedValues.length < headers.length) {
        while (normalizedValues.length < headers.length) normalizedValues.push('');
        normalizedRows++;
      } else if (normalizedValues.length > headers.length) {
        const overflowStart = headers.length - 1;
        normalizedValues[overflowStart] = normalizedValues.slice(overflowStart).join(delimiter);
        normalizedValues.length = headers.length;
        normalizedRows++;
      }

      const row: Record<string, string> = {};
      headers.forEach((header: string, index: number) => {
        row[header] = sanitizeCell(normalizedValues[index] ?? '');
      });
      rows.push(row);
    }

    if (normalizedRows > 0) {
      console.warn(`Normalized ${normalizedRows} rows due to column count mismatch`);
    }

    console.log(`Parsed ${rows.length} data rows`);

    // Only delete existing data on the FIRST chunk (append=false or not set)
    if (!append) {
      const { error: deleteError } = await supabaseClient
        .from('csv_knowledge_data')
        .delete()
        .eq('widget_id', widgetId);

      if (deleteError) {
        console.error('Error deleting old CSV data:', deleteError);
      }
    }

    const INLINE_EMBEDDING_ROW_LIMIT = 200; // per-chunk limit (small since chunks are ~500 rows)
    const shouldGenerateInlineEmbeddings = rows.length <= INLINE_EMBEDDING_ROW_LIMIT;

    // The widget's own AI key is only read when this chunk is embedded inline;
    // larger chunks defer embeddings and never need it.
    let customApiKey: string | null = null;
    let customProvider: string | null = null;
    if (shouldGenerateInlineEmbeddings) {
      const { data: widgetConfig } = await supabaseClient
        .from('widget_configurations')
        .select('custom_ai_api_key, custom_ai_provider')
        .eq('id', widgetId)
        .maybeSingle();
      customApiKey = widgetConfig?.custom_ai_api_key || null;
      customProvider = widgetConfig?.custom_ai_provider || null;
    }
    let fallbackEmbeddingCount = 0;
    let customKeyDisabled = false;

    // Insert rows in batches
    const INSERT_BATCH_SIZE = shouldGenerateInlineEmbeddings ? 20 : 500;
    let insertedCount = 0;
    let embeddedCount = 0;

    for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
      const batch = rows.slice(i, i + INSERT_BATCH_SIZE);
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

        if (shouldGenerateInlineEmbeddings && contentText.length > 10) {
          try {
            if (customApiKey && !customKeyDisabled) {
              embedding = await generateEmbedding(contentText, customApiKey, customProvider);
            }

            if (!embedding) {
              if (customApiKey && !customKeyDisabled) {
                customKeyDisabled = true;
                console.warn('[parse-csv] Custom key unavailable, switching to system embeddings');
              }
              embedding = await generateEmbedding(contentText, null, null);
              if (embedding && customApiKey) fallbackEmbeddingCount++;
            }

            if (embedding) embeddedCount++;
          } catch (e) {
            console.warn('Failed to generate embedding for row:', e);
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

      const { error: insertError } = await supabaseClient
        .from('csv_knowledge_data')
        .insert(insertData);

      if (insertError) {
        console.error('Error inserting CSV batch:', insertError);
      } else {
        insertedCount += batch.length;
      }
    }

    if (!shouldGenerateInlineEmbeddings) {
      console.warn(`[parse-csv] Deferred embeddings for chunk (${rows.length} rows)`);
    }

    console.log(`Successfully stored ${insertedCount} rows with ${embeddedCount} embeddings (append=${!!append})`);

    return new Response(
      JSON.stringify({
        success: true,
        rowCount: insertedCount,
        embeddedCount,
        normalizedRows,
        parsedRows: allCsvRows.length,
        parseStrategy: parseOutcome.strategy,
        delimiter: delimiter === '\t' ? 'TAB' : delimiter,
        headers,
        append: !!append,
      }),
      { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in parse-csv function:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error occurred' }),
      {
        status: 500,
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
