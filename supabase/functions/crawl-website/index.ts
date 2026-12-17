import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";
import { generateEmbedding } from "../_shared/embeddings.ts";
import {
  CrawlWebsiteRequestSchema,
  sanitizeDocumentContent,
  MAX_DOCUMENT_CHAR_LENGTH,
} from "../_shared/validation.ts";

const FIRECRAWL_API_KEY = Deno.env.get("FIRECRAWL_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");

// Widgets that opt into the fast-crawl path (skips HEAD sweeps and enforces a
// wall-clock budget). Add your own widget ids here.
const FAST_CRAWL_WIDGET_IDS = new Set<string>([]);
// Wall-clock guards. The platform kills the isolate at ~150s, so every phase
// must be measured against ONE request-wide clock, not per-phase clocks.
const TOTAL_BUDGET_MS = 100_000;      // stop starting new scrape batches after this
const PERSIST_RESERVE_MS = 20_000;    // headroom kept for embedding + DB writes
const DISCOVERY_BUDGET_MS = 25_000;   // map + sitemap walk

serve(async (req: Request) => {
  const requestStartedAt = Date.now();
  const elapsed = () => Date.now() - requestStartedAt;

  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `crawl-website:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      console.error("[crawl-website] Supabase not configured");
      return corsErrorResponse("Supabase not configured", 500, adminCorsHeaders);
    }

    // Create client with user's token for auth verification
    const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    const authResult = await requireAuth(req, {
      supabaseClient: supabaseAuth,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[crawl-website] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    console.log('[crawl-website] User authenticated:', user.id);

    const parseResult = CrawlWebsiteRequestSchema.safeParse(await req.json().catch(() => ({})));
    if (!parseResult.success) {
      console.error("[crawl-website] Invalid payload", parseResult.error.issues);
      return corsErrorResponse("Invalid payload", 400, adminCorsHeaders);
    }

    const { widgetId, url, maxPages = 50 } = parseResult.data;

    if (!widgetId || !url) {
      return corsErrorResponse("widgetId and url are required", 400, adminCorsHeaders);
    }

    const fastCrawl = FAST_CRAWL_WIDGET_IDS.has(widgetId);
    if (fastCrawl) {
      console.log(`[crawl-website] fast-crawl enabled for widget ${widgetId}`);
    }

    if (!FIRECRAWL_API_KEY) {
      console.error("FIRECRAWL_API_KEY not configured");
      return corsErrorResponse("Firecrawl connector not configured. Please connect Firecrawl in Settings.", 500, adminCorsHeaders);
    }

    if (!SUPABASE_SERVICE_ROLE_KEY) {
      return corsErrorResponse("Supabase service role not configured", 500, adminCorsHeaders);
    }

    // Create service role client for database operations
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // ========== AUTHORIZATION: Verify widget ownership ==========
    const { data: widget, error: widgetError } = await supabase
      .from("widget_configurations")
      .select("owner_user_id, crawl_exclude_paths")
      .eq("id", widgetId)
      .single();

    if (widgetError || !widget) {
      console.error("[crawl-website] Widget not found:", widgetId);
      return corsErrorResponse("Widget not found", 404, adminCorsHeaders);
    }

    const excludePaths: string[] = Array.isArray((widget as { crawl_exclude_paths?: unknown }).crawl_exclude_paths)
      ? ((widget as { crawl_exclude_paths: string[] }).crawl_exclude_paths)
          .map((p) => String(p || "").trim().toLowerCase())
          .filter(Boolean)
      : [];

    // Check if user is the widget owner
    if (widget.owner_user_id !== user.id) {
      // Also check if user is an admin
      const { data: adminRole } = await supabase
        .from("user_roles")
        .select("id")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();

      if (!adminRole) {
        console.error(`[crawl-website] User ${user.id} is not authorized for widget ${widgetId}`);
        return corsErrorResponse("Unauthorized - you do not own this widget", 403, adminCorsHeaders);
      }
      console.log(`[crawl-website] Admin user ${user.id} authorized for widget ${widgetId}`);
    }

    console.log(`[crawl-website] User ${user.id} authorized for widget ${widgetId}`);

    // Format URL
    let formattedUrl = url.trim();
    if (!formattedUrl.startsWith("http://") && !formattedUrl.startsWith("https://")) {
      formattedUrl = `https://${formattedUrl}`;
    }

    console.log(`[crawl-website] Starting crawl for widget ${widgetId}: ${formattedUrl}`);

    // Step 1: Map the website to discover all URLs
    console.log("[crawl-website] Step 1: Mapping website to discover URLs...");
    const mapResponse = await fetch("https://api.firecrawl.dev/v1/map", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url: formattedUrl,
        limit: maxPages,
        includeSubdomains: false,
      }),
    });

    if (!mapResponse.ok) {
      const errorData = await mapResponse.json();
      console.error("[crawl-website] Map API error:", errorData);
      return corsErrorResponse(errorData.error || "Failed to map website", mapResponse.status, adminCorsHeaders);
    }

    const mapData = await mapResponse.json();
    const mapUrls: string[] = mapData.links || [];

    // === SITEMAP MERGE ===
    // Firecrawl /v1/map sometimes misses pages on JS-rendered sites. Pull the
    // site's sitemap(s) directly and merge so we never miss listed URLs.
    const sitemapUrls = new Set<string>();
    // Child sitemaps are fetched concurrently (capped) and the whole walk is
    // bounded by DISCOVERY_BUDGET_MS so a large sitemap index can never eat
    // the request budget and cause a 504.
    async function loadSitemap(sitemapUrl: string, depth = 0): Promise<void> {
      if (depth > 2) return;
      if (elapsed() > DISCOVERY_BUDGET_MS) return;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(sitemapUrl, {
          signal: controller.signal,
          headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (sitemap)" },
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const xml = await res.text();
        const locs = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1]);
        const isIndex = /<sitemapindex/i.test(xml);
        if (isIndex) {
          const CONCURRENCY = 5;
          for (let i = 0; i < locs.length; i += CONCURRENCY) {
            if (elapsed() > DISCOVERY_BUDGET_MS) {
              console.warn(`[crawl-website] Discovery budget hit while walking ${sitemapUrl} (${i}/${locs.length} child sitemaps)`);
              return;
            }
            await Promise.all(locs.slice(i, i + CONCURRENCY).map((child) => loadSitemap(child, depth + 1)));
          }
        } else {
          for (const u of locs) sitemapUrls.add(u);
        }
      } catch (e) {
        console.warn(`[crawl-website] Sitemap fetch failed for ${sitemapUrl}:`, (e as Error).message);
      }
    }
    try {
      const origin = new URL(formattedUrl).origin;
      await Promise.all([
        loadSitemap(`${origin}/sitemap.xml`),
        loadSitemap(`${origin}/sitemap_index.xml`),
      ]);
    } catch { /* ignore */ }
    console.log(`[crawl-website] Discovery finished at ${elapsed()}ms`);


    const merged = new Set<string>(mapUrls);
    for (const u of sitemapUrls) merged.add(u);
    const discoveredAll: string[] = Array.from(merged);
    console.log(`[crawl-website] Map: ${mapUrls.length} URLs, Sitemap: ${sitemapUrls.size} URLs, Merged: ${discoveredAll.length}`);

    // Drop non-HTML endpoints (sitemaps, JSON feeds, plain text). Sitemap children
    // are still parsed above for discovery — they must never be scraped as pages.
    const NON_PAGE_EXT = /\.(xml|json|txt|rss|atom|gz|csv|pdf|xlsx?|docx?)$/i;
    const pageCandidates = discoveredAll.filter((u) => {
      try {
        const path = new URL(u).pathname;
        if (NON_PAGE_EXT.test(path)) {
          console.log(`[crawl-website] Skipping non-page URL: ${u}`);
          return false;
        }
        return true;
      } catch {
        return false;
      }
    });

    // Apply per-widget exclude filter (case-insensitive substring match on URL path)
    // IMPORTANT: filtering happens BEFORE the maxPages cap, otherwise excluded URLs
    // (e.g. thousands of product pages) consume the entire cap and starve the crawl.
    const eligibleUrls: string[] = excludePaths.length === 0
      ? pageCandidates
      : pageCandidates.filter((u) => {
          try {
            const path = new URL(u).pathname.toLowerCase();
            return !excludePaths.some((p) => path.includes(p));
          } catch {
            return true;
          }
        });

    const rawUrls: string[] = eligibleUrls.slice(0, maxPages);
    console.log(
      `[crawl-website] Discovery: ${discoveredAll.length} raw → ${pageCandidates.length} page URLs → ${eligibleUrls.length} after exclude rules → ${rawUrls.length} after maxPages cap (${maxPages})`,
    );

    if (rawUrls.length === 0) {
      return corsResponse({ success: true, message: "No pages found to scrape", pagesScraped: 0 }, {}, adminCorsHeaders);
    }


    // === URL HEALTH CHECK ===
    // Validate all discovered URLs with HEAD requests before scraping
    // This prevents dead/broken links from entering the knowledge base
    const urls: string[] = [];
    const deadUrls: string[] = [];

    if (fastCrawl) {
      console.log(`[crawl-website] fast-crawl: skipping initial HEAD sweep for ${widgetId} (${rawUrls.length} URLs)`);
      urls.push(...rawUrls);
    } else {
      console.log(`[crawl-website] Step 1b: Health-checking ${rawUrls.length} URLs...`);
      const healthCheckBatchSize = 10;

      for (let i = 0; i < rawUrls.length; i += healthCheckBatchSize) {
        // Never let the HEAD sweep consume the request budget.
        if (elapsed() > DISCOVERY_BUDGET_MS + 20_000) {
          console.warn(`[crawl-website] HEAD sweep budget reached at ${elapsed()}ms — accepting remaining ${rawUrls.length - i} URLs unchecked`);
          urls.push(...rawUrls.slice(i));
          break;
        }
        const batch = rawUrls.slice(i, i + healthCheckBatchSize);

        const results = await Promise.allSettled(
          batch.map(async (checkUrl: string) => {
            try {
              const controller = new AbortController();
              const timeout = setTimeout(() => controller.abort(), 5000);
              const headRes = await fetch(checkUrl, {
                method: "HEAD",
                redirect: "follow",
                signal: controller.signal,
                headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)" },
              });
              clearTimeout(timeout);
              // Accept 2xx and 3xx as valid
              if (headRes.status < 400) {
                return { url: checkUrl, alive: true };
              }
              // Some servers reject HEAD — retry with GET
              if (headRes.status === 405 || headRes.status === 403) {
                const controller2 = new AbortController();
                const timeout2 = setTimeout(() => controller2.abort(), 5000);
                const getRes = await fetch(checkUrl, {
                  method: "GET",
                  redirect: "follow",
                  signal: controller2.signal,
                  headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)", "Range": "bytes=0-0" },
                });
                clearTimeout(timeout2);
                return { url: checkUrl, alive: getRes.status < 400 };
              }
              return { url: checkUrl, alive: false };
            } catch {
              return { url: checkUrl, alive: false };
            }
          })
        );
        for (const result of results) {
          if (result.status === "fulfilled") {
            if (result.value.alive) {
              urls.push(result.value.url);
            } else {
              deadUrls.push(result.value.url);
              console.warn(`[crawl-website] Dead link excluded: ${result.value.url}`);
            }
          }
        }
      }

      console.log(`[crawl-website] Health check complete: ${urls.length} alive, ${deadUrls.length} dead/excluded`);
    }

    if (urls.length === 0) {
      return corsResponse({
        success: true,
        message: "All discovered URLs are dead or unreachable",
        pagesFound: rawUrls.length,
        pagesScraped: 0,
        deadUrls: deadUrls.length,
      }, {}, adminCorsHeaders);
    }

    // === URL PRIORITY SORTING ===
    // Crawl order: 1) Contact/store info  2) Informational pages  3) Categories/products
    const PRIORITY_CASESTUDY = 0; // case studies, portfolio, projects, work — index FIRST
    const PRIORITY_CONTACT = 1;   // contact, about, store info, opening hours, location
    const PRIORITY_INFO = 2;      // FAQ, terms, shipping, returns, blog, news
    const PRIORITY_CATEGORY = 3;  // categories, collections
    const PRIORITY_PRODUCT = 4;   // individual products, items
    const PRIORITY_OTHER = 3;     // everything else treated as informational

    function getUrlPriority(pageUrl: string): number {
      const lower = pageUrl.toLowerCase();
      const path = new URL(lower).pathname;

      // Priority 0: Case studies / portfolio / projects / work showcases (highest)
      const caseStudyPatterns = [
        '/case-stud', '/case_stud', '/cases/', '/portfolio', '/projects/',
        '/project/', '/work/', '/our-work', '/showcase', '/references/',
        '/klanten/', '/customers/',
      ];
      if (caseStudyPatterns.some(p => path.includes(p))) return PRIORITY_CASESTUDY;

      // Priority 1: Contact & store information pages
      const contactPatterns = [
        '/contact', '/about', '/over-ons', '/about-us', '/store', '/winkel',
        '/location', '/locatie', '/opening', '/hours', '/uren', '/team',
        '/customer-service', '/klantenservice', '/service', '/support',
        '/faq', '/help', '/shipping', '/verzending', '/returns', '/retour',
        '/privacy', '/terms', '/voorwaarden', '/impressum', '/imprint',
      ];
      if (contactPatterns.some(p => path.includes(p))) return PRIORITY_CONTACT;
      // Root/home page is also high priority (often has store info)
      if (path === '/' || path === '') return PRIORITY_CONTACT;

      // Priority 1: Informational / editorial pages
      const infoPatterns = [
        '/blog', '/news', '/nieuws', '/article', '/guide', '/info',
        '/page', '/pagina', '/review', '/testimonial',
      ];
      if (infoPatterns.some(p => path.includes(p))) return PRIORITY_INFO;

      // Priority 3: Product detail pages (typically have IDs, SKUs, or deep paths)
      const productPatterns = [
        '/product/', '/products/', '/item/', '/p/', '/dp/',
        '/artikel/', '/producten/',
      ];
      if (productPatterns.some(p => path.includes(p))) return PRIORITY_PRODUCT;

      // Priority 2: Category / collection pages
      const categoryPatterns = [
        '/categor', '/collection', '/shop/', '/catalog',
        '/assortiment', '/afdeling', '/merk', '/brand',
      ];
      if (categoryPatterns.some(p => path.includes(p))) return PRIORITY_CATEGORY;

      return PRIORITY_OTHER;
    }

    // Sort URLs by priority (lower number = higher priority), preserve original order within same priority
    const prioritizedUrls = [...urls].sort((a, b) => getUrlPriority(a) - getUrlPriority(b));
    console.log(`[crawl-website] URL priority order: contact/info first, then categories, then products`);

    let sortedUrls = prioritizedUrls;
    let alreadyIndexed = 0;

    if (fastCrawl) {
      // === INCREMENTAL / RESUMABLE CRAWL ===
      // Large sites cannot be scraped inside one edge-function invocation. Instead
      // of wiping the knowledge base each run (which pinned coverage to whatever
      // fit in a single time budget), keep existing documents, drop only pages that
      // vanished from the site, and skip pages refreshed within the last 24h so a
      // repeated Sync continues where the previous run stopped.
      const { data: existingDocs, error: existingError } = await supabase
        .from("knowledge_documents")
        .select("id, source_url, updated_at")
        .eq("widget_id", widgetId)
        .eq("source_type", "website");

      if (existingError) {
        console.warn("[crawl-website] Error loading existing documents:", existingError);
      }

      const discovered = new Set(prioritizedUrls);
      const staleIds: string[] = [];
      const freshUrls = new Set<string>();
      const freshCutoff = Date.now() - 24 * 60 * 60 * 1000;

      for (const doc of existingDocs || []) {
        const docUrl = (doc as { source_url: string | null }).source_url || "";
        if (!discovered.has(docUrl)) {
          staleIds.push((doc as { id: string }).id);
          continue;
        }
        const updatedAt = Date.parse((doc as { updated_at: string }).updated_at || "");
        if (!Number.isNaN(updatedAt) && updatedAt > freshCutoff) {
          freshUrls.add(docUrl);
        }
      }

      if (staleIds.length > 0) {
        const { error: staleError } = await supabase
          .from("knowledge_documents")
          .delete()
          .in("id", staleIds);
        if (staleError) {
          console.warn("[crawl-website] Error removing stale documents:", staleError);
        } else {
          console.log(`[crawl-website] Removed ${staleIds.length} documents for pages no longer on the site`);
        }
      }

      alreadyIndexed = freshUrls.size;
      sortedUrls = prioritizedUrls.filter((u) => !freshUrls.has(u));
      console.log(`[crawl-website] Incremental crawl: ${alreadyIndexed} pages already fresh, ${sortedUrls.length} to (re)index`);
    } else {
      // Legacy behaviour for widgets not on the fast-crawl path: full rebuild.
      const { error: deleteError } = await supabase
        .from("knowledge_documents")
        .delete()
        .eq("widget_id", widgetId)
        .eq("source_type", "website");

      if (deleteError) {
        console.warn("[crawl-website] Error deleting old documents:", deleteError);
      }
    }

    if (sortedUrls.length > 0) {
      console.log(`[crawl-website] First URLs to crawl: ${sortedUrls.slice(0, 5).join(', ')}`);
    }

    // Step 2: Scrape each verified-alive URL and store content
    let successCount = 0;
    let failedCount = 0;
    let deferredCount = 0;
    const scrapedPages: Array<{ url: string; title: string; status: "success" | "failed" | "dead" }> = [];
    
    // Add dead URLs to report
    for (const deadUrl of deadUrls) {
      scrapedPages.push({ url: deadUrl, title: deadUrl, status: "dead" });
    }

    // Process URLs in small batches to stay under Firecrawl's rate limit (priority order)
    const batchSize = 3;
    const BATCH_DELAY_MS = 400;
    // Never START a new batch past this point; the tail is reserved for
    // embedding/DB persistence so the request always returns a response.
    const SCRAPE_DEADLINE_MS = TOTAL_BUDGET_MS - PERSIST_RESERVE_MS;

    let partial = false;
    let stoppedAtIndex = 0;
    let rateLimitedCount = 0;

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    // Scrape a single URL, retrying on 429 with backoff (respecting Retry-After).
    async function scrapeWithRetry(pageUrl: string): Promise<Response | "rate_limited"> {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const res = await fetch("https://api.firecrawl.dev/v1/scrape", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            url: pageUrl,
            formats: ["markdown"],
            onlyMainContent: true,
          }),
        });

        if (res.status !== 429) return res;

        // Drain the body so the connection can be reused
        try { await res.text(); } catch { /* ignore */ }

        if (attempt === maxAttempts) return "rate_limited";
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 8000)
          : 1000 * Math.pow(2, attempt - 1);
        console.warn(`[crawl-website] 429 on ${pageUrl}, retry ${attempt}/${maxAttempts - 1} in ${waitMs}ms`);
        await sleep(waitMs);
      }
      return "rate_limited";
    }

    for (let i = 0; i < sortedUrls.length; i += batchSize) {
      // Applies to every widget — a 504 is never an acceptable outcome.
      if (elapsed() > SCRAPE_DEADLINE_MS) {
        partial = true;
        stoppedAtIndex = i;
        const remaining = sortedUrls.slice(i);
        deferredCount += remaining.length;
        console.warn(`[crawl-website] time budget reached at ${elapsed()}ms — stopped at ${i}/${sortedUrls.length}, deferring ${remaining.length} URLs (will resume on next sync)`);
        break;
      }

      if (i > 0) await sleep(BATCH_DELAY_MS);
      const batch = sortedUrls.slice(i, i + batchSize);
      
      await Promise.all(
        batch.map(async (pageUrl: string) => {
          try {
            console.log(`[crawl-website] Scraping: ${pageUrl}`);
            
            const scrapeResponse = await scrapeWithRetry(pageUrl);

            if (scrapeResponse === "rate_limited") {
              // Not a broken page — leave it for the next sync run.
              console.warn(`[crawl-website] Rate limited (deferred): ${pageUrl}`);
              rateLimitedCount++;
              deferredCount++;
              partial = true;
              return;
            }

            if (!scrapeResponse.ok) {
              console.warn(`[crawl-website] Failed to scrape ${pageUrl}: ${scrapeResponse.status}`);
              scrapedPages.push({ url: pageUrl, title: pageUrl, status: "failed" });
              failedCount++;
              return;
            }



            const scrapeData = await scrapeResponse.json();
            const markdown = (scrapeData.data?.markdown || "").toString();
            const title = scrapeData.data?.metadata?.title || new URL(pageUrl).pathname || pageUrl;

            if (!markdown.trim()) {
              console.warn(`[crawl-website] No content found for ${pageUrl}`);
              scrapedPages.push({ url: pageUrl, title, status: "failed" });
              failedCount++;
              return;
            }

            const sanitizedContent = sanitizeDocumentContent(markdown);
            if (!sanitizedContent) {
              console.warn(`[crawl-website] Sanitized content empty for ${pageUrl}`);
              scrapedPages.push({ url: pageUrl, title, status: "failed" });
              failedCount++;
              return;
            }

            // Strip internal links from content that point to dead pages
            // This prevents the AI from using URLs found inside scraped page content
            // that return 404 on the live site
            const internalUrlRegex = /https?:\/\/[^\s<>")\]},;|']+/gi;
            const contentUrls = sanitizedContent.match(internalUrlRegex) || [];
            const uniqueContentUrls = [...new Set(contentUrls.map((u: string) => u.replace(/[.,;]+$/, '')))];
            
            // Health-check URLs found within the scraped content (batch of 10, 4s timeout)
            let cleanedContent = sanitizedContent;
            if (uniqueContentUrls.length > 0 && !fastCrawl) {
              const deadContentUrls = new Set<string>();
              const contentCheckBatch = 10;
              // Cap at 100 URLs per page to stay within time limits
              const urlsToCheck = uniqueContentUrls.slice(0, 100);
              
              for (let j = 0; j < urlsToCheck.length; j += contentCheckBatch) {
                const urlBatch = urlsToCheck.slice(j, j + contentCheckBatch);
                const checkResults = await Promise.allSettled(
                  urlBatch.map(async (checkUrl: string) => {
                    // Skip the page's own URL — we already validated it
                    if (checkUrl === pageUrl) return { url: checkUrl, alive: true };
                    try {
                      const ctrl = new AbortController();
                      const t = setTimeout(() => ctrl.abort(), 4000);
                      const res = await fetch(checkUrl, {
                        method: "HEAD",
                        redirect: "follow",
                        signal: ctrl.signal,
                        headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)" },
                      });
                      clearTimeout(t);
                      if (res.status < 400) return { url: checkUrl, alive: true };
                      if (res.status === 405 || res.status === 403) {
                        const ctrl2 = new AbortController();
                        const t2 = setTimeout(() => ctrl2.abort(), 4000);
                        const res2 = await fetch(checkUrl, {
                          method: "GET",
                          redirect: "follow",
                          signal: ctrl2.signal,
                          headers: { "User-Agent": "ZeroHassle-Crawler/1.0 (link-checker)", Range: "bytes=0-0" },
                        });
                        clearTimeout(t2);
                        return { url: checkUrl, alive: res2.status < 400 };
                      }
                      return { url: checkUrl, alive: false };
                    } catch {
                      return { url: checkUrl, alive: false };
                    }
                  })
                );
                for (const r of checkResults) {
                  if (r.status === "fulfilled" && !r.value.alive) {
                    deadContentUrls.add(r.value.url);
                  }
                }
              }
              
              if (deadContentUrls.size > 0) {
                console.log(`[crawl-website] Stripping ${deadContentUrls.size} dead embedded URLs from ${pageUrl}`);
                // Remove markdown links with dead URLs: [text](dead-url) → text
                cleanedContent = cleanedContent.replace(
                  /\[([^\]]*)\]\((https?:\/\/[^)]+)\)/g,
                  (match: string, text: string, linkUrl: string) => {
                    const clean = linkUrl.replace(/[.,;]+$/, '');
                    return (deadContentUrls.has(clean) || deadContentUrls.has(linkUrl)) ? text : match;
                  }
                );
                // Remove bare dead URLs
                cleanedContent = cleanedContent.replace(
                  /(?<!\]\()(?<!\()(https?:\/\/[^\s<>")\]]+)/g,
                  (bareUrl: string) => {
                    const clean = bareUrl.replace(/[.,;]+$/, '');
                    return (deadContentUrls.has(clean) || deadContentUrls.has(bareUrl)) ? '' : bareUrl;
                  }
                );
              }
            }

            const truncatedContent = cleanedContent.slice(0, MAX_DOCUMENT_CHAR_LENGTH);

            // Generate embedding for semantic search (RAG)
            console.log(`[crawl-website] Generating embedding for: ${title}`);
            const embedding = await generateEmbedding(truncatedContent);
            
            // Store in knowledge_documents with embedding
            const insertData: Record<string, unknown> = {
              widget_id: widgetId,
              file_name: title.slice(0, 255),
              content: truncatedContent,
              source_type: "website",
              source_url: pageUrl,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            
            // Only add embedding if successfully generated
            if (embedding) {
              insertData.embedding = JSON.stringify(embedding);
              console.log(`[crawl-website] Embedding generated for: ${title}`);
            } else {
              console.warn(`[crawl-website] No embedding generated for: ${title}`);
            }

            // Incremental mode keeps previously indexed rows, so replace this
            // page's existing document instead of creating a duplicate.
            if (fastCrawl) {
              await supabase
                .from("knowledge_documents")
                .delete()
                .eq("widget_id", widgetId)
                .eq("source_type", "website")
                .eq("source_url", pageUrl);
            }
            

            
            const { error: insertError } = await supabase
              .from("knowledge_documents")
              .insert(insertData);

            if (insertError) {
              console.error(`[crawl-website] Error storing ${pageUrl}:`, insertError);
              scrapedPages.push({ url: pageUrl, title, status: "failed" });
              failedCount++;
            } else {
              scrapedPages.push({ url: pageUrl, title, status: "success" });
              successCount++;
            }
          } catch (err) {
            console.error(`[crawl-website] Error processing ${pageUrl}:`, err);
            scrapedPages.push({ url: pageUrl, title: pageUrl, status: "failed" });
            failedCount++;
          }
        })
      );

      // Small delay between batches to respect rate limits
      if (i + batchSize < sortedUrls.length) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    // Update widget's website_last_synced_at timestamp
    const { error: updateError } = await supabase
      .from("widget_configurations")
      .update({ website_last_synced_at: new Date().toISOString() })
      .eq("id", widgetId);

    if (updateError) {
      console.warn("[crawl-website] Error updating last synced timestamp:", updateError);
    }

    // Log the crawl operation for audit purposes
    try {
      await supabase.from("admin_audit_log").insert({
        user_id: user.id,
        action: "crawl_website",
        target_type: "widget",
        target_id: widgetId,
        details: {
          url: formattedUrl,
          pagesFound: rawUrls.length,
          pagesAlive: urls.length,
          pagesDead: deadUrls.length,
          pagesScraped: successCount,
          pagesFailed: failedCount,
        },
        ip_address: req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "unknown",
      });
    } catch (auditError) {
      console.warn("[crawl-website] Failed to log audit entry:", auditError);
    }

    console.log(`[crawl-website] Completed. Success: ${successCount}, Failed: ${failedCount}, Deferred: ${deferredCount} (rate limited: ${rateLimitedCount}), Dead: ${deadUrls.length}`);

    const totalIndexed = alreadyIndexed + successCount;
    const totalPages = alreadyIndexed + sortedUrls.length;
    const responseMessage = partial
      ? `Indexed ${totalIndexed} of ${totalPages} pages (${deferredCount} remaining) — click Sync again to continue.`
      : (fastCrawl
        ? `Knowledge base up to date: ${totalIndexed} pages indexed (${successCount} refreshed this run, ${failedCount} failed, ${deadUrls.length} dead links excluded)`
        : `Crawled ${successCount} pages successfully (${failedCount} failed, ${deadUrls.length} dead links excluded)`);


    return corsResponse({
      success: true,
      partial,
      message: responseMessage,
      pagesFound: rawUrls.length,
      pagesAlive: urls.length,
      pagesDead: deadUrls.length,
      pagesScraped: successCount,
      pagesFailed: failedCount,
      pagesSkipped: alreadyIndexed,
      pagesIndexedTotal: totalIndexed,
      pagesDeferred: deferredCount,
      pagesRateLimited: rateLimitedCount,

      scrapedPages,
    }, {}, adminCorsHeaders);
  } catch (error) {
    console.error("[crawl-website] Error:", error);
    return corsErrorResponse(error instanceof Error ? error.message : "Unknown error", 500, adminCorsHeaders);
  }
});
