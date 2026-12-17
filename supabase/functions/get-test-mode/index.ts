import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

// This function is used by other edge functions to check test mode settings
// It doesn't require authentication as it's called internally

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { data, error } = await supabase
      .from("global_settings")
      .select("value")
      .eq("key", "test_mode")
      .single();

    if (error && error.code !== "PGRST116") throw error;

    const testMode = data?.value || {
      enabled: false,
      simulate_emails: false,
      skip_payments: false,
    };

    return new Response(
      JSON.stringify(testMode),
      { headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[GET-TEST-MODE] Error:", errorMessage);
    return new Response(
      JSON.stringify({ enabled: false, simulate_emails: false, skip_payments: false }),
      { headers: { ...widgetCorsHeaders, "Content-Type": "application/json" } }
    );
  }
});
