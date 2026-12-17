import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify the user
    const anonClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!);
    const { data: { user }, error: authError } = await anonClient.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { widgetId, feedUrl } = await req.json();

    if (!widgetId || !feedUrl) {
      return new Response(JSON.stringify({ error: "widgetId and feedUrl are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validate URL
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(feedUrl);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) throw new Error("Invalid protocol");
    } catch {
      return new Response(JSON.stringify({ error: "Invalid feed URL" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify widget ownership
    const { data: widget, error: widgetError } = await supabase
      .from("widget_configurations")
      .select("id, owner_user_id")
      .eq("id", widgetId)
      .single();

    if (widgetError || !widget) {
      return new Response(JSON.stringify({ error: "Widget not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (widget.owner_user_id !== user.id) {
      // Check if user is admin
      const { data: roleData } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      
      if (!roleData) {
        return new Response(JSON.stringify({ error: "Not authorized for this widget" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Fetch the feed
    const feedResponse = await fetch(feedUrl, {
      headers: { "User-Agent": "ZeroHassle-FeedSync/1.0" },
      signal: AbortSignal.timeout(30000),
    });

    if (!feedResponse.ok) {
      return new Response(JSON.stringify({ error: `Feed returned ${feedResponse.status}` }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const feedText = await feedResponse.text();
    const contentType = feedResponse.headers.get("content-type") || "";

    let products: Record<string, string>[] = [];

    // Try to parse as JSON first
    if (contentType.includes("json") || feedText.trim().startsWith("{") || feedText.trim().startsWith("[")) {
      try {
        const jsonData = JSON.parse(feedText);
        const items = Array.isArray(jsonData) ? jsonData : (jsonData.products || jsonData.items || jsonData.data || []);
        products = items.map((item: Record<string, unknown>) => {
          const flat: Record<string, string> = {};
          for (const [key, value] of Object.entries(item)) {
            flat[key] = typeof value === "object" ? JSON.stringify(value) : String(value ?? "");
          }
          return flat;
        });
      } catch {
        // Not valid JSON, try CSV
      }
    }

    // Try CSV parsing
    if (products.length === 0 && (contentType.includes("csv") || contentType.includes("text"))) {
      const lines = feedText.split("\n").filter((l) => l.trim());
      if (lines.length > 1) {
        const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
        for (let i = 1; i < lines.length; i++) {
          const values = lines[i].split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
          const row: Record<string, string> = {};
          headers.forEach((h, idx) => {
            row[h] = values[idx] || "";
          });
          products.push(row);
        }
      }
    }

    // Try XML parsing (basic)
    if (products.length === 0 && (contentType.includes("xml") || feedText.trim().startsWith("<"))) {
      // Simple XML item extraction for common feed formats
      const itemRegex = /<item[^>]*>([\s\S]*?)<\/item>/gi;
      const tagRegex = /<([a-zA-Z_:][a-zA-Z0-9._:-]*)(?:\s[^>]*)?>([^<]*)<\/\1>/g;
      let match;
      while ((match = itemRegex.exec(feedText)) !== null) {
        const itemXml = match[1];
        const row: Record<string, string> = {};
        let tagMatch;
        while ((tagMatch = tagRegex.exec(itemXml)) !== null) {
          const tagName = tagMatch[1].replace(/^g:/, ""); // strip Google namespace
          row[tagName] = tagMatch[2].trim();
        }
        if (Object.keys(row).length > 0) {
          products.push(row);
        }
      }

      // Also try <product> or <entry> tags
      if (products.length === 0) {
        const altRegex = /<(?:product|entry)[^>]*>([\s\S]*?)<\/(?:product|entry)>/gi;
        while ((match = altRegex.exec(feedText)) !== null) {
          const itemXml = match[1];
          const row: Record<string, string> = {};
          let tagMatch;
          while ((tagMatch = tagRegex.exec(itemXml)) !== null) {
            const tagName = tagMatch[1].replace(/^g:/, "");
            row[tagName] = tagMatch[2].trim();
          }
          if (Object.keys(row).length > 0) {
            products.push(row);
          }
        }
      }
    }

    if (products.length === 0) {
      return new Response(JSON.stringify({ error: "No products could be parsed from the feed" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Limit to 20000 products
    const maxProducts = 20000;
    const limitedProducts = products.slice(0, maxProducts);

    // Delete existing feed data for this widget (only feed-sourced data)
    await supabase
      .from("csv_knowledge_data")
      .delete()
      .eq("widget_id", widgetId)
      .eq("file_name", "ecommerce-feed");

    // Insert products in batches
    const batchSize = 500;
    let inserted = 0;

    for (let i = 0; i < limitedProducts.length; i += batchSize) {
      const batch = limitedProducts.slice(i, i + batchSize).map((product) => {
        const contentText = Object.entries(product)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" | ");

        return {
          widget_id: widgetId,
          file_name: "ecommerce-feed",
          row_data: product,
          content_text: contentText.slice(0, 10000),
        };
      });

      const { error: insertError } = await supabase
        .from("csv_knowledge_data")
        .insert(batch);

      if (insertError) {
        console.error("Batch insert error:", insertError);
      } else {
        inserted += batch.length;
      }
    }

    // Generate embeddings via regenerate-embeddings function
    try {
      await fetch(`${supabaseUrl}/functions/v1/regenerate-embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${supabaseServiceKey}`,
        },
        body: JSON.stringify({ widgetId, source: "csv_knowledge_data" }),
      });
    } catch (e) {
      console.error("Embedding generation trigger error:", e);
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `Imported ${inserted} products from feed`,
        count: inserted,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("sync-ecommerce-feed error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
