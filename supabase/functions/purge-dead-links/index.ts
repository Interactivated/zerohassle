import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

/**
 * Purge dead links from knowledge_documents content for a given widget.
 * - Extracts all internal URLs from document content
 * - Health-checks them with HEAD (GET fallback)
 * - Removes dead URLs from the markdown content
 * - Updates the documents in-place
 */

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");

async function isUrlAlive(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const headRes = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)" },
    });
    clearTimeout(timeout);
    if (headRes.status < 400) return true;

    // Fallback for servers that reject HEAD
    if (headRes.status === 405 || headRes.status === 403) {
      const controller2 = new AbortController();
      const timeout2 = setTimeout(() => controller2.abort(), 6000);
      const getRes = await fetch(url, {
        method: "GET",
        redirect: "follow",
        signal: controller2.signal,
        headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)", Range: "bytes=0-0" },
      });
      clearTimeout(timeout2);
      return getRes.status < 400;
    }
    return false;
  } catch {
    return false;
  }
}

/** Remove dead markdown links from content, keeping the link text */
function stripDeadLinksFromMarkdown(content: string, deadUrls: Set<string>): string {
  if (deadUrls.size === 0) return content;

  // Strip markdown links: [text](url) → text
  let cleaned = content.replace(
    /\[([^\]]*)\]\((https?:\/\/[^)]+)\)/g,
    (match, text, url) => {
      const cleanUrl = url.replace(/[.,;]+$/, "");
      if (deadUrls.has(cleanUrl) || deadUrls.has(url)) {
        return text; // Keep text, remove link
      }
      return match;
    }
  );

  // Strip bare URLs that are dead
  cleaned = cleaned.replace(
    /(?<!\]\()(?<!\()(https?:\/\/[^\s<>")\]]+)/g,
    (url) => {
      const cleanUrl = url.replace(/[.,;]+$/, "");
      if (deadUrls.has(cleanUrl) || deadUrls.has(url)) {
        return ""; // Remove bare dead URL
      }
      return url;
    }
  );

  return cleaned;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return corsErrorResponse("Backend not configured", 500, adminCorsHeaders);
    }

    const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const authResult = await requireAuth(req, {
      supabaseClient: supabaseAuth,
      corsHeaders: adminCorsHeaders,
      logger: (msg, ctx) => console.warn("[purge-dead-links] Auth:", msg, ctx),
    });
    if ("response" in authResult) return authResult.response;

    const user = authResult.user;
    const { widgetId } = await req.json().catch(() => ({}));
    if (!widgetId) {
      return corsErrorResponse("widgetId is required", 400, adminCorsHeaders);
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Verify widget ownership
    const { data: widget } = await supabase
      .from("widget_configurations")
      .select("owner_user_id")
      .eq("id", widgetId)
      .single();

    if (!widget) return corsErrorResponse("Widget not found", 404, adminCorsHeaders);
    if (widget.owner_user_id !== user.id) {
      const { data: adminRole } = await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      if (!adminRole) return corsErrorResponse("Unauthorized", 403, adminCorsHeaders);
    }

    // Fetch all website-sourced documents for this widget
    const { data: docs, error: fetchErr } = await supabase
      .from("knowledge_documents")
      .select("id, content, source_url")
      .eq("widget_id", widgetId)
      .eq("source_type", "website");

    if (fetchErr || !docs) {
      return corsErrorResponse("Failed to fetch documents", 500, adminCorsHeaders);
    }

    console.log(`[purge-dead-links] Processing ${docs.length} documents for widget ${widgetId}`);

    // Step 1: Extract all unique URLs from all documents
    const urlRegex = /https?:\/\/[^\s<>")\]},;|']+/gi;
    const allUrls = new Set<string>();
    for (const doc of docs) {
      const matches = doc.content.match(urlRegex);
      if (matches) {
        for (const url of matches) {
          allUrls.add(url.replace(/[.,;]+$/, ""));
        }
      }
      if (doc.source_url) allUrls.add(doc.source_url);
    }

    console.log(`[purge-dead-links] Found ${allUrls.size} unique URLs to check`);

    // Step 2: Health-check all URLs in batches
    const urlArray = [...allUrls];
    const deadUrls = new Set<string>();
    const BATCH_SIZE = 15;

    for (let i = 0; i < urlArray.length; i += BATCH_SIZE) {
      const batch = urlArray.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async (url) => ({ url, alive: await isUrlAlive(url) }))
      );
      for (const { url, alive } of results) {
        if (!alive) {
          deadUrls.add(url);
          console.log(`[purge-dead-links] Dead: ${url}`);
        }
      }
    }

    console.log(`[purge-dead-links] ${deadUrls.size} dead URLs found out of ${allUrls.size}`);

    if (deadUrls.size === 0) {
      return corsResponse({
        success: true,
        message: "No dead links found",
        totalUrls: allUrls.size,
        deadUrls: 0,
        documentsUpdated: 0,
      }, {}, adminCorsHeaders);
    }

    // Step 3: Strip dead links from document content and update
    let documentsUpdated = 0;
    let documentsDeleted = 0;

    for (const doc of docs) {
      // If the source_url itself is dead, delete the entire document
      if (doc.source_url && deadUrls.has(doc.source_url)) {
        const { error: delErr } = await supabase
          .from("knowledge_documents")
          .delete()
          .eq("id", doc.id);
        if (!delErr) {
          documentsDeleted++;
          console.log(`[purge-dead-links] Deleted doc with dead source: ${doc.source_url}`);
        }
        continue;
      }

      const cleaned = stripDeadLinksFromMarkdown(doc.content, deadUrls);
      if (cleaned !== doc.content) {
        const { error: updateErr } = await supabase
          .from("knowledge_documents")
          .update({ content: cleaned, updated_at: new Date().toISOString() })
          .eq("id", doc.id);
        if (!updateErr) documentsUpdated++;
      }
    }

    // Also purge dead URLs from CSV data
    const { data: csvRows } = await supabase
      .from("csv_knowledge_data")
      .select("id, row_data, content_text")
      .eq("widget_id", widgetId);

    let csvRowsDeleted = 0;
    if (csvRows) {
      for (const row of csvRows) {
        const rowStr = typeof row.row_data === "string" ? row.row_data : JSON.stringify(row.row_data || "");
        const rowUrls = rowStr.match(urlRegex) || [];
        const hasDead = rowUrls.some((u: string) => deadUrls.has(u.replace(/[.,;]+$/, "")));
        if (hasDead) {
          await supabase.from("csv_knowledge_data").delete().eq("id", row.id);
          csvRowsDeleted++;
        }
      }
    }

    // Audit log
    try {
      await supabase.from("admin_audit_log").insert({
        user_id: user.id,
        action: "purge_dead_links",
        target_type: "widget",
        target_id: widgetId,
        details: {
          totalUrls: allUrls.size,
          deadUrls: deadUrls.size,
          documentsUpdated,
          documentsDeleted,
          csvRowsDeleted,
        },
        ip_address: req.headers.get("x-forwarded-for") || "unknown",
      });
    } catch { /* non-critical */ }

    console.log(`[purge-dead-links] Done. Updated: ${documentsUpdated}, Deleted: ${documentsDeleted}, CSV purged: ${csvRowsDeleted}`);

    return corsResponse({
      success: true,
      message: `Purged ${deadUrls.size} dead links`,
      totalUrls: allUrls.size,
      deadUrls: deadUrls.size,
      deadUrlList: [...deadUrls].slice(0, 50),
      documentsUpdated,
      documentsDeleted,
      csvRowsDeleted,
    }, {}, adminCorsHeaders);
  } catch (error) {
    console.error("[purge-dead-links] Error:", error);
    return corsErrorResponse(error instanceof Error ? error.message : "Unknown error", 500, adminCorsHeaders);
  }
});
