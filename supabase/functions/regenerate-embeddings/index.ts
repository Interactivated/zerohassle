import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import { flattenRowToText } from "../_shared/chunking.ts";
import { requireAuth } from "../_shared/auth.ts";
import { isTrustedMachineRequest } from "../_shared/internal-auth.ts";
import { verifyUserWidgetManageAccess } from "../_shared/security.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Auth: scheduled job (CRON_SECRET), another edge function (service role key),
    // or a signed-in user who manages the widget. The anon key and missing
    // tokens are rejected.
    const isMachineCall = await isTrustedMachineRequest(req);
    let callerUserId: string | null = null;
    if (!isMachineCall) {
      const authResult = await requireAuth(req, { supabaseClient: supabase });
      if ("response" in authResult) return authResult.response;
      callerUserId = authResult.user.id;
    }

    const { widgetId, type = "all", skipCustomKey = false, maxRows = 500, continueProcessing = false } = await req.json();

    if (!widgetId || typeof widgetId !== "string") {
      return new Response(JSON.stringify({ error: "widgetId is required" }), {
        status: 400,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      });
    }

    if (callerUserId && !(await verifyUserWidgetManageAccess(supabase, callerUserId, widgetId))) {
      return new Response(JSON.stringify({ error: "You do not have access to this widget" }), {
        status: 403,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch widget's custom AI key for embedding generation
    const { data: widgetConfig } = await supabase
      .from("widget_configurations")
      .select("custom_ai_api_key, custom_ai_provider")
      .eq("id", widgetId)
      .single();

    // If skipCustomKey is true, go straight to system Gemini key (useful when custom key is exhausted)
    const customApiKey = skipCustomKey ? null : (widgetConfig?.custom_ai_api_key || null);
    const customProvider = skipCustomKey ? null : (widgetConfig?.custom_ai_provider || "openai");
    let fallbackEmbeddingCount = 0;

    const results = { csv: { total: 0, embedded: 0, errors: 0 }, docs: { total: 0, embedded: 0, errors: 0 } };

    // Regenerate CSV embeddings
    if (type === "all" || type === "csv") {
      console.log(`[regenerate-embeddings] Processing CSV rows (maxRows=${maxRows})...`);

      // Fetch rows missing embeddings in batches
      let offset = 0;
      const FETCH_SIZE = 200;
      const BATCH_SIZE = 10;
      let totalProcessed = 0;

      while (totalProcessed < maxRows) {
        const remaining = maxRows - totalProcessed;
        const fetchSize = Math.min(FETCH_SIZE, remaining);
        
        const { data: rows, error } = await supabase
          .from("csv_knowledge_data")
          .select("id, row_data, content_text, embedding")
          .eq("widget_id", widgetId)
          .is("embedding", null)
          .range(offset, offset + fetchSize - 1);

        if (error) {
          console.error("[regenerate-embeddings] Fetch error:", error.message);
          break;
        }
        if (!rows || rows.length === 0) break;

        results.csv.total += rows.length;

        // Process in batches
        for (let i = 0; i < rows.length; i += BATCH_SIZE) {
          const batch = rows.slice(i, i + BATCH_SIZE);

          await Promise.all(
            batch.map(async (row) => {
              try {
                // Generate content_text if missing
                let contentText = row.content_text;
                if (!contentText && row.row_data) {
                  contentText = flattenRowToText(
                    typeof row.row_data === "string"
                      ? JSON.parse(row.row_data)
                      : row.row_data
                  );
                }

                if (!contentText || contentText.length < 5) {
                  results.csv.errors++;
                  return;
                }

                // Try custom key first; fall back to system Gemini key if it fails.
                let embedding = await generateEmbedding(contentText, customApiKey, customProvider);
                if (!embedding && customApiKey) {
                  console.warn("[regenerate-embeddings] Custom key failed for CSV row, falling back to system Gemini");
                  embedding = await generateEmbedding(contentText, null, null);
                  if (embedding) fallbackEmbeddingCount++;
                }
                if (!embedding) {
                  results.csv.errors++;
                  return;
                }

                const { error: updateError } = await supabase
                  .from("csv_knowledge_data")
                  .update({
                    content_text: contentText,
                    embedding: JSON.stringify(embedding),
                  })
                  .eq("id", row.id);

                if (updateError) {
                  console.error("[regenerate-embeddings] CSV update error:", updateError.message);
                  results.csv.errors++;
                } else {
                  results.csv.embedded++;
                }
              } catch (e) {
                console.error("[regenerate-embeddings] CSV row error:", e);
                results.csv.errors++;
              }
            })
          );

          // Log progress
          if ((i + BATCH_SIZE) % 100 === 0 || i + BATCH_SIZE >= rows.length) {
            console.log(
              `[regenerate-embeddings] CSV progress: ${results.csv.embedded}/${results.csv.total} embedded`
            );
          }
        }

        totalProcessed += rows.length;
        // If we got less than fetchSize, we're done
        if (rows.length < fetchSize) break;
        offset += fetchSize;
      }
      
      // Check if there are more rows to process
      const { count: remainingCount } = await supabase
        .from("csv_knowledge_data")
        .select("id", { count: "exact", head: true })
        .eq("widget_id", widgetId)
        .is("embedding", null);
      
      // Self-continuation: if there are more rows, fire off another request
      if (remainingCount && remainingCount > 0 && continueProcessing) {
        console.log(`[regenerate-embeddings] ${remainingCount} rows remaining — scheduling continuation...`);
        const selfUrl = `${supabaseUrl}/functions/v1/regenerate-embeddings`;
        // Fire-and-forget continuation
        fetch(selfUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${supabaseServiceKey}`,
          },
          body: JSON.stringify({ widgetId, type: "csv", skipCustomKey, maxRows, continueProcessing: true }),
        }).catch(e => console.error("[regenerate-embeddings] Continuation fire error:", e));
      }
    }

    // Regenerate knowledge document embeddings
    if (type === "all" || type === "docs") {
      console.log("[regenerate-embeddings] Processing knowledge documents...");

      const { data: docs, error: docsError } = await supabase
        .from("knowledge_documents")
        .select("id, content, file_name")
        .eq("widget_id", widgetId)
        .is("embedding", null);

      if (docsError) {
        console.error("[regenerate-embeddings] Docs fetch error:", docsError.message);
      } else if (docs && docs.length > 0) {
        results.docs.total = docs.length;
        const DOC_BATCH = 5;

        for (let i = 0; i < docs.length; i += DOC_BATCH) {
          const batch = docs.slice(i, i + DOC_BATCH);

          await Promise.all(
            batch.map(async (doc) => {
              try {
                if (!doc.content || doc.content.length < 10) {
                  results.docs.errors++;
                  return;
                }

                // Try custom key first; fall back to system Gemini key if it fails.
                let embedding = await generateEmbedding(doc.content, customApiKey, customProvider);
                if (!embedding && customApiKey) {
                  console.warn("[regenerate-embeddings] Custom key failed for doc, falling back to system Gemini");
                  embedding = await generateEmbedding(doc.content, null, null);
                  if (embedding) fallbackEmbeddingCount++;
                }
                if (!embedding) {
                  results.docs.errors++;
                  return;
                }

                const { error: updateError } = await supabase
                  .from("knowledge_documents")
                  .update({ embedding: JSON.stringify(embedding) })
                  .eq("id", doc.id);

                if (updateError) {
                  console.error("[regenerate-embeddings] Doc update error:", updateError.message);
                  results.docs.errors++;
                } else {
                  results.docs.embedded++;
                }
              } catch (e) {
                console.error("[regenerate-embeddings] Doc error:", e);
                results.docs.errors++;
              }
            })
          );
        }
      }
    }

    console.log("[regenerate-embeddings] Complete:", results, `fallbackEmbeddingCount=${fallbackEmbeddingCount}`);

    return new Response(JSON.stringify({ success: true, results, fallbackEmbeddingCount }), {
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[regenerate-embeddings] Error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
    );
  }
});
