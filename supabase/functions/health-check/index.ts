import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";

interface HealthCheckResult {
  name: string;
  status: "healthy" | "degraded" | "unhealthy";
  latency?: number;
  message?: string;
  lastChecked: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (health check is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `health-check:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const results: HealthCheckResult[] = [];
    const timestamp = new Date().toISOString();

    // 1. Check Database Connection
    const dbStart = performance.now();
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
      
      const { error } = await supabase.from("widget_configurations").select("id").limit(1);
      const dbLatency = Math.round(performance.now() - dbStart);
      
      if (error) {
        results.push({
          name: "Database",
          status: "unhealthy",
          latency: dbLatency,
          message: error.message,
          lastChecked: timestamp,
        });
      } else {
        results.push({
          name: "Database",
          status: dbLatency > 2000 ? "degraded" : "healthy",
          latency: dbLatency,
          message: dbLatency > 2000 ? "High latency detected" : "Connected",
          lastChecked: timestamp,
        });
      }
    } catch (e: unknown) {
      results.push({
        name: "Database",
        status: "unhealthy",
        message: e instanceof Error ? e.message : "Unknown error",
        lastChecked: timestamp,
      });
    }

    // 2. Check Supabase Auth
    const authStart = performance.now();
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
      
      // Try to list users (admin operation) as health check
      const { error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
      const authLatency = Math.round(performance.now() - authStart);
      
      if (error) {
        results.push({
          name: "Authentication",
          status: "unhealthy",
          latency: authLatency,
          message: error.message,
          lastChecked: timestamp,
        });
      } else {
        results.push({
          name: "Authentication",
          status: authLatency > 3000 ? "degraded" : "healthy",
          latency: authLatency,
          message: authLatency > 3000 ? "High latency detected" : "Operational",
          lastChecked: timestamp,
        });
      }
    } catch (e: unknown) {
      results.push({
        name: "Authentication",
        status: "unhealthy",
        message: e instanceof Error ? e.message : "Unknown error",
        lastChecked: timestamp,
      });
    }

    // 3. Check Storage
    const storageStart = performance.now();
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
      
      const { error } = await supabase.storage.listBuckets();
      const storageLatency = Math.round(performance.now() - storageStart);
      
      if (error) {
        results.push({
          name: "File Storage",
          status: "unhealthy",
          latency: storageLatency,
          message: error.message,
          lastChecked: timestamp,
        });
      } else {
        results.push({
          name: "File Storage",
          status: storageLatency > 2000 ? "degraded" : "healthy",
          latency: storageLatency,
          message: storageLatency > 2000 ? "High latency detected" : "Operational",
          lastChecked: timestamp,
        });
      }
    } catch (e: unknown) {
      results.push({
        name: "File Storage",
        status: "unhealthy",
        message: e instanceof Error ? e.message : "Unknown error",
        lastChecked: timestamp,
      });
    }

    // 4. Check OpenAI API (if configured)
    const openaiKey = Deno.env.get("OPENAI_API_KEY");
    if (openaiKey) {
      const aiStart = performance.now();
      try {
        const response = await fetch("https://api.openai.com/v1/models", {
          headers: {
            "Authorization": `Bearer ${openaiKey}`,
          },
        });
        const aiLatency = Math.round(performance.now() - aiStart);
        
        if (!response.ok) {
          results.push({
            name: "AI Service (OpenAI)",
            status: "unhealthy",
            latency: aiLatency,
            message: `API returned ${response.status}`,
            lastChecked: timestamp,
          });
        } else {
          results.push({
            name: "AI Service (OpenAI)",
            status: aiLatency > 3000 ? "degraded" : "healthy",
            latency: aiLatency,
            message: aiLatency > 3000 ? "High latency detected" : "Connected",
            lastChecked: timestamp,
          });
        }
      } catch (e: unknown) {
        results.push({
          name: "AI Service (OpenAI)",
          status: "unhealthy",
          message: e instanceof Error ? e.message : "Unknown error",
          lastChecked: timestamp,
        });
      }
    } else {
      results.push({
        name: "AI Service (OpenAI)",
        status: "degraded",
        message: "API key not configured",
        lastChecked: timestamp,
      });
    }

    // 5. Check Resend Email (if configured)
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (resendKey) {
      const emailStart = performance.now();
      try {
        const response = await fetch("https://api.resend.com/domains", {
          headers: {
            "Authorization": `Bearer ${resendKey}`,
          },
        });
        const emailLatency = Math.round(performance.now() - emailStart);
        
        if (!response.ok) {
          results.push({
            name: "Email Service (Resend)",
            status: "unhealthy",
            latency: emailLatency,
            message: `API returned ${response.status}`,
            lastChecked: timestamp,
          });
        } else {
          results.push({
            name: "Email Service (Resend)",
            status: emailLatency > 2000 ? "degraded" : "healthy",
            latency: emailLatency,
            message: emailLatency > 2000 ? "High latency detected" : "Connected",
            lastChecked: timestamp,
          });
        }
      } catch (e: unknown) {
        results.push({
          name: "Email Service (Resend)",
          status: "unhealthy",
          message: e instanceof Error ? e.message : "Unknown error",
          lastChecked: timestamp,
        });
      }
    } else {
      results.push({
        name: "Email Service (Resend)",
        status: "degraded",
        message: "API key not configured",
        lastChecked: timestamp,
      });
    }

    // 6. Check Stripe (if configured)
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (stripeKey) {
      const stripeStart = performance.now();
      try {
        const response = await fetch("https://api.stripe.com/v1/balance", {
          headers: {
            "Authorization": `Bearer ${stripeKey}`,
          },
        });
        const stripeLatency = Math.round(performance.now() - stripeStart);
        
        if (!response.ok) {
          results.push({
            name: "Payment Service (Stripe)",
            status: "unhealthy",
            latency: stripeLatency,
            message: `API returned ${response.status}`,
            lastChecked: timestamp,
          });
        } else {
          results.push({
            name: "Payment Service (Stripe)",
            status: stripeLatency > 2000 ? "degraded" : "healthy",
            latency: stripeLatency,
            message: stripeLatency > 2000 ? "High latency detected" : "Connected",
            lastChecked: timestamp,
          });
        }
      } catch (e: unknown) {
        results.push({
          name: "Payment Service (Stripe)",
          status: "unhealthy",
          message: e instanceof Error ? e.message : "Unknown error",
          lastChecked: timestamp,
        });
      }
    } else {
      results.push({
        name: "Payment Service (Stripe)",
        status: "degraded",
        message: "API key not configured",
        lastChecked: timestamp,
      });
    }

    // Calculate overall status
    const unhealthyCount = results.filter(r => r.status === "unhealthy").length;
    const degradedCount = results.filter(r => r.status === "degraded").length;
    
    let overallStatus: "healthy" | "degraded" | "unhealthy";
    if (unhealthyCount > 0) {
      overallStatus = "unhealthy";
    } else if (degradedCount > 0) {
      overallStatus = "degraded";
    } else {
      overallStatus = "healthy";
    }

    return new Response(
      JSON.stringify({
        status: overallStatus,
        timestamp,
        services: results,
        summary: {
          total: results.length,
          healthy: results.filter(r => r.status === "healthy").length,
          degraded: degradedCount,
          unhealthy: unhealthyCount,
        },
      }),
      {
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error: unknown) {
    console.error("Health check error:", error);
    return new Response(
      JSON.stringify({
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        status: 500,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});