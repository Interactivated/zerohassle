# Vibecoding Lessons Learned — ZeroHassle AI Project

> **Author:** ZeroHassle Team  
> **Last updated:** March 2026  
> **Context:** This document captures the lessons learned while building ZeroHassle AI — a production-grade, multi-tenant AI chat widget and support desk platform — using vibecoding (AI-assisted development with [Lovable](https://lovable.dev)).

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [RAG & AI Search Challenges](#2-rag--ai-search-challenges)
3. [URL Hallucination & Dead Links](#3-url-hallucination--dead-links)
4. [Embeddable Widget Architecture](#4-embeddable-widget-architecture)
5. [Multi-Tenant Configuration](#5-multi-tenant-configuration)
6. [Security & Row-Level Security](#6-security--row-level-security)
7. [Prompt Engineering Lessons](#7-prompt-engineering-lessons)
8. [General Vibecoding Insights](#8-general-vibecoding-insights)
9. [Key Takeaways](#9-key-takeaways)

---

## 1. Project Overview

ZeroHassle AI is a multi-tenant AI chat widget platform designed for website owners, e-commerce businesses, and enterprise clients. It combines:

- **AI-powered chat widget** — embeddable on any website via a single script tag
- **Knowledge base** — CSV product catalogues, web scraping, Google Drive sync
- **RAG (Retrieval-Augmented Generation)** — semantic search with vector embeddings for accurate, grounded answers
- **Live chat & support ticketing** — human handoff, agent assignments, email notifications
- **Admin dashboard** — centralised management for multiple widgets across domains
- **Subscription billing** — Stripe integration with trial management and plan tiers
- **Canary/stable deployment pipeline** — GitHub Actions for safe, staged widget releases

The platform serves sensitive markets (fintech, healthcare) and adheres to OWASP, GDPR, DORA, and applicable ISO standards for the EU, UK, and United States.

### Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| Backend | Supabase (via Lovable Cloud): PostgreSQL, Edge Functions (Deno), Auth, Storage |
| AI | Google Gemini (embeddings + chat), OpenAI (optional custom keys) |
| Deployment | Lovable preview/publish, GitHub Actions (widget builds), Canary/Stable pipeline |

---

## 2. RAG & AI Search Challenges

### Challenge: Stop Words Polluting Search Results

**Problem:** When a user searched for "show me Led Zeppelin t-shirts," the keyword-based fallback search matched every product containing common words like "me," "led," or "show." This returned hundreds of irrelevant results.

**Solution:** We implemented a stop-word filter that strips common words (articles, pronouns, prepositions) before performing keyword searches. The stop-word list covers English and Dutch (for our initial Dutch e-commerce client). Additionally, we prioritised phrase matching over individual word matching — a query containing "Led Zeppelin" first attempts to match the full phrase before falling back to individual terms.

**Lesson:** *Never assume raw user input is suitable for database queries. Always pre-process search terms, especially when combining semantic (embedding-based) and keyword (text-based) search strategies.*

---

### Challenge: Embedding Coverage Gaps

**Problem:** After uploading a 3,103-row product CSV, only 103 rows received embeddings. The edge function timed out before processing the full dataset. Queries for products beyond those 103 rows returned nothing — the system silently failed.

**Solution:** We introduced a **chunked upload** system with a self-continuation pattern:

1. The frontend splits large CSVs into ~500-row chunks and sends them sequentially with an `append` flag.
2. The `parse-csv` edge function processes each chunk independently.
3. For embedding generation, a separate `regenerate-embeddings` function processes rows in batches of 10, with a `maxRows` cap per invocation.
4. When more rows remain, the function fires a **self-continuation request** — calling itself again via HTTP to process the next batch, avoiding the single-invocation timeout.

```typescript
// Self-continuation pattern (from regenerate-embeddings/index.ts)
if (remainingCount > 0 && continueProcessing) {
  fetch(selfUrl, {
    method: "POST",
    headers: { "Authorization": `Bearer ${supabaseServiceKey}` },
    body: JSON.stringify({ widgetId, type: "csv", maxRows, continueProcessing: true }),
  }).catch(e => console.error("Continuation error:", e));
}
```

**Lesson:** *Edge functions have hard timeout limits. Design long-running operations as resumable, idempotent pipelines. Never assume a single function invocation can process an entire dataset.*

---

### Challenge: Token Budget Management

**Problem:** Product CSVs contain many columns (SKU, categories, slugs, metadata), but the AI context window has a finite token budget. Including all fields left insufficient room for image URLs and product links — the most valuable information for end users.

**Solution:** We implemented selective field inclusion in the `flattenRowToText` function, stripping low-value fields (internal IDs, URL slugs, category paths) while preserving high-value fields (product name, price, description, image URLs, product URLs). The system prompt explicitly instructs the AI to prioritise image + link display.

**Lesson:** *RAG is not just about retrieval accuracy — it's about what you retrieve. Curate the information density of your context window deliberately.*

---

### Challenge: Result Flooding

**Problem:** When the AI found 30+ matching products, it dumped them all into a single response — creating a wall of images and links that was unusable on mobile and overwhelming on desktop.

**Solution:** We implemented a **5+5 pagination rule** via the system prompt:

- Maximum **5 products** displayed as clickable image cards (`[![Name](IMG)](URL)` format)
- Up to **5 additional products** as text-only links
- The AI must end with *"Would you like to see more results?"*
- Only show the next batch when the user confirms

**Lesson:** *AI output formatting is a UX problem, not just a prompt problem. Set hard limits on output volume and implement pagination — users process information in small batches.*

---

## 3. URL Hallucination & Dead Links

### Challenge: AI Fabricating URLs

**Problem:** The AI occasionally generated URLs that looked plausible but didn't exist in the knowledge base. For example, it would construct URLs by combining a domain with a product slug, producing links like `https://example.com/product-name-xl-blue` that returned 404s.

**Solution:** We built a **code-level URL sanitisation post-processor** that runs on every AI response before it reaches the user:

1. Collect all valid URLs from the RAG context (the actual data retrieved from the database).
2. Build a normalised `Set<string>` for O(1) lookups.
3. After the AI generates its response, scan for all URLs in the output.
4. Strip any URL not present in the valid set.
5. Log stripped URLs to a `hallucination_logs` table for monitoring.

```typescript
// Post-processor approach (conceptual)
const validUrls = new Set(ragResults.map(r => normalizeUrl(r.url)));
const cleaned = aiResponse.replace(urlRegex, (match) => {
  return validUrls.has(normalizeUrl(match)) ? match : '';
});
```

**Lesson:** *Never rely solely on prompt instructions to prevent hallucination. Prompt-level guardrails reduce frequency but don't eliminate the problem. Code-level validation is the only reliable defence.*

---

### Challenge: Dead Links from Stale Data

**Problem:** Products in the uploaded CSV had been discontinued or moved on the client's website. The AI correctly retrieved these products from the knowledge base, but users clicking the links got 404 errors from the external site.

**Solution:** We created a `purge-dead-links` edge function that:

1. Fetches all product URLs from `csv_knowledge_data` for a given widget.
2. Sends HEAD requests to each URL (with rate limiting to avoid overwhelming the target server).
3. Flags or removes entries that return 404/410 status codes.
4. Can be triggered manually or scheduled via cron.

**Lesson:** *Your AI is only as good as its data. Implement data freshness checks, especially when knowledge bases reference external URLs that you don't control.*

---

## 4. Embeddable Widget Architecture

### Challenge: CSS Isolation

**Problem:** The chat widget is embedded on third-party websites via a `<script>` tag. Host page CSS (resets, frameworks, custom styles) would clash with the widget's styles, causing layout breaks, wrong fonts, and invisible elements.

**Solution:** We use **Shadow DOM** to fully encapsulate the widget:

- The widget creates a Shadow Root and renders the React app inside it.
- All widget CSS is injected into the Shadow Root, not the document head.
- Critically, we do **NOT** import `index.css` (which contains Tailwind's base/reset layer) in the widget entry point — doing so would reset styles on the host page.

**Lesson:** *Shadow DOM is essential for embeddable widgets. But be careful with CSS frameworks like Tailwind — their reset/base layers can leak out and destroy host page styling if not properly scoped.*

---

### Challenge: Build Configuration

**Problem:** The same codebase serves two purposes: (1) a full admin dashboard SPA, and (2) a lightweight embeddable widget. These have completely different build requirements.

**Solution:** We use an environment variable (`BUILD_WIDGET`) to switch Vite's configuration:

- **Dashboard build:** Standard SPA with code splitting, lazy routes, and tree shaking.
- **Widget build:** IIFE format, all dynamic imports inlined, single JS + CSS output file, no code splitting.

```typescript
// vite.config.ts
if (isWidgetBuild) {
  return {
    build: {
      lib: { entry: "src/widget-entry.tsx", formats: ["iife"] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  };
}
```

**Lesson:** *When a single codebase serves multiple deployment targets, make the build configuration environment-driven and keep the entry points separate.*

---

### Challenge: Safe Widget Deployment

**Problem:** Deploying a broken widget update would immediately affect all live customer websites.

**Solution:** We implemented a **canary/stable deployment pipeline**:

1. `./build-widget.sh` builds to `public/canary/` by default.
2. The canary version is tested on our own domain first.
3. Once validated, `./promote-widget.sh` copies canary assets to `public/live/` (stable).
4. Each widget configuration has a `widget_version` field — widgets can be pinned to canary or stable independently.
5. A `promote-widget-to-stable` edge function handles the promotion server-side with audit logging.

**Lesson:** *Embeddable code that runs on customer websites needs a stricter deployment pipeline than your own application. Always have a staging channel and a promotion step.*

---

## 5. Multi-Tenant Configuration

### Challenge: Domain-Based Widget Lookup

**Problem:** Each customer's website needs to load the correct widget configuration without requiring manual configuration in the embed snippet.

**Solution:** The widget automatically detects the host domain from `window.location.hostname` and sends it to the `get-widget-config` edge function. The backend normalises the domain (stripping `www.`, protocol, port) and matches it against the `widget_configurations.domain` field. This includes special handling for Lovable preview URLs (`id-preview--<uuid>.lovable.app` ↔ `<uuid>.lovableproject.com`).

**Lesson:** *Domain normalisation is harder than it looks. Account for www/non-www, ports, preview/staging URLs, and trailing slashes. Centralise this logic in a shared utility.*

---

## 6. Security & Row-Level Security

### Challenge: RLS Policy Gaps

**Problem:** We discovered missing RLS policies only when implementing new features. For example, the "remove knowledge source" feature required DELETE policies on `knowledge_documents` and `document_chunks` — which didn't exist yet.

**Solution:** We adopted a checklist approach: whenever a new feature touches a table, we explicitly verify that SELECT, INSERT, UPDATE, and DELETE policies exist for all relevant roles (owner, admin, agent, anonymous). We use **security-definer functions** (like `has_role()`) to avoid recursive RLS checks.

**Lesson:** *RLS policies are not "set and forget." Every new feature is an opportunity for a policy gap. Review policies whenever you add CRUD operations to a table.*

---

### Challenge: Service Role Key Exposure

**Problem:** Early iterations accidentally included the Supabase service role key in client-side code, which would bypass all RLS policies.

**Solution:** Strict separation: the service role key is **only** used in edge functions (server-side). The client uses the anon key exclusively. We never store private keys in code — they're managed as environment secrets.

**Lesson:** *The anon key is safe to expose; the service role key is not. This distinction is critical for Supabase projects. Audit every import of the Supabase client to ensure the correct key is used.*

---

## 7. Prompt Engineering Lessons

### Lesson: Code Beats Prompts for Format Enforcement

Prompt instructions like "always format product results as image cards" work ~80% of the time. The AI occasionally ignores them, especially with complex queries or long conversations. **Code-level post-processing** (URL validation, format normalisation, output truncation) is the only way to guarantee consistent output.

### Lesson: Explicit Format Mandates Reduce Inconsistency

Instead of "show products with images," we mandate the exact markdown format:

```
[![Product Name](IMAGE_URL)](PRODUCT_URL)
**Price:** €49.00
```

The more specific the format instruction, the more consistently the AI follows it.

### Lesson: Quantity Restrictions Work Well in Prompts

Unlike format instructions, **quantity restrictions** ("show maximum 5 products") are reliably followed by modern LLMs. The 5+5 pagination rule works consistently via prompt alone without needing code enforcement.

---

## 8. General Vibecoding Insights

### Always Verify AI-Generated Migrations

Lovable generates SQL migrations for database changes. **Always review them before applying.** We caught issues like:

- CHECK constraints using `now()` (which must be immutable in PostgreSQL) — replaced with validation triggers.
- Missing `ON DELETE CASCADE` on foreign keys that would leave orphaned rows.
- Overly permissive RLS policies that would expose data across tenants.

### Test with Real Data Early

The 103/3,103 embedding gap was invisible during development with small test datasets. It only surfaced when a real client uploaded their full product catalogue. **Load realistic data volumes as early as possible.**

### Iterative Refinement Is the Vibecoding Superpower

Complex problems (like RAG search quality) are rarely solved in one conversation round. The pattern that works:

1. **Describe the symptom** (e.g., "search returns irrelevant results")
2. **Inspect the data** (check what's actually in the database)
3. **Identify the root cause** (stop words, missing embeddings, etc.)
4. **Implement a targeted fix** (stop-word filter, embedding backfill)
5. **Test with the same query** and iterate

Each round narrows the problem. Don't expect to solve complex issues in a single prompt.

### Document Deployment Flows

With canary/stable pipelines, GitHub Actions, edge function deployments, and database migrations all in play, it's easy to lose track of what's deployed where. We maintain deployment documentation (`docs/WIDGET_DEPLOYMENT.md`, `BUILD_WIDGET.md`) and use audit logs for every promotion event.

### Keep Edge Functions Idempotent and Resumable

Edge functions that process data should be safe to retry:

- Use upserts instead of inserts where possible.
- Track progress (e.g., "rows with null embedding") so re-runs pick up where they left off.
- The self-continuation pattern handles timeout limits gracefully.

### Vibecoding Doesn't Replace Architecture Thinking

AI-assisted development accelerates implementation, but it doesn't replace the need to:

- **Design your data model** carefully before generating tables.
- **Plan your security model** (RLS policies, role hierarchy) upfront.
- **Define your deployment strategy** before building CI/CD pipelines.
- **Understand your compliance requirements** (GDPR, DORA) before they become retrofits.

The AI is an excellent pair programmer, but you still need to be the architect.

---

## 9. Key Takeaways

| # | Takeaway |
|---|----------|
| 1 | **Code-level guardrails > prompt-level guardrails** for preventing AI hallucination and enforcing output format. |
| 2 | **Design for resumability** — edge functions, data pipelines, and embedding generation must handle timeouts gracefully. |
| 3 | **Shadow DOM is non-negotiable** for embeddable widgets on third-party sites. |
| 4 | **RLS policies need continuous review** — every new feature is a potential security gap. |
| 5 | **Test with production-scale data early** — small test datasets hide critical scaling issues. |
| 6 | **Canary/stable deployment** protects your customers from breaking changes. |
| 7 | **Data freshness matters** — stale knowledge bases produce correct-looking but broken results. |
| 8 | **Vibecoding excels at iterative refinement** — complex problems get solved round by round, not in one shot. |
| 9 | **AI assists implementation, not architecture** — you still need to design the system yourself. |
| 10 | **Always verify generated migrations** — review SQL before it touches production data. |

---

*This document is a living record. As the project evolves, new lessons will be added.*
