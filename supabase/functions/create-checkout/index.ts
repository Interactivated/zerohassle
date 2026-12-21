import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

const logStep = (step: string, details?: unknown) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[CREATE-CHECKOUT] ${step}${detailsStr}`);
};

// Price ID to plan mapping
const PRICE_TO_PLAN: Record<string, { plan: string; limit: number }> = {
  // Pro monthly
  "price_1RQS0WDKJfcG5yMXgOVPJiHY": { plan: "pro", limit: 3 },
  "price_1SqYQtIzPLuAYVY4IVOZ4zFz": { plan: "pro", limit: 3 },
  // Pro annual
  "price_1RQS17DKJfcG5yMX9zQDgIb4": { plan: "pro", limit: 3 },
  "price_1SqYSWIzPLuAYVY4cRz8kpXd": { plan: "pro", limit: 3 },
  // Plus monthly
  "price_1RQS1tDKJfcG5yMXeZHJHHcL": { plan: "plus", limit: 5 },
  "price_1SqYTdIzPLuAYVY4WlqLT9rD": { plan: "plus", limit: 5 },
  // Plus annual
  "price_1RQS27DKJfcG5yMXoeSCFGDU": { plan: "plus", limit: 5 },
  "price_1SqYUUIzPLuAYVY4QTYvQ0Ll": { plan: "plus", limit: 5 },
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `create-checkout:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    logStep("Function started");

    const authResult = await requireAuth(req, {
      supabaseClient: supabaseClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[create-checkout] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    if (!user?.email) throw new Error("User not authenticated or email not available");

    logStep("User authenticated", { userId: user.id });

    const { priceId, billingInterval } = await req.json();
    if (!priceId) throw new Error("Price ID is required");

    logStep("Price ID received", { priceId, billingInterval });

    // Check test mode settings
    const { data: settingsData } = await supabaseClient
      .from("global_settings")
      .select("value")
      .eq("key", "test_mode")
      .single();

    const testMode = settingsData?.value as { enabled: boolean; skip_payments: boolean } | null;
    
    if (testMode?.enabled && testMode?.skip_payments) {
      logStep("Test mode with skip_payments enabled - bypassing Stripe");

      // Determine plan from price ID
      const planInfo = PRICE_TO_PLAN[priceId] || { plan: "pro", limit: 3 };
      
      logStep("Upgrading without payment", { plan: planInfo.plan, limit: planInfo.limit });

      // Calculate subscription end (30 days for monthly, 365 for annual)
      const isAnnual = billingInterval === 'annual';
      const periodEnd = new Date();
      periodEnd.setDate(periodEnd.getDate() + (isAnnual ? 365 : 30));

      // Update subscription directly
      const { error: updateError } = await supabaseClient
        .from("subscriptions")
        .upsert({
          user_id: user.id,
          plan_type: planInfo.plan,
          status: "active",
          widget_limit: planInfo.limit,
          trial_ends_at: null,
          current_period_end: periodEnd.toISOString(),
          updated_at: new Date().toISOString(),
        }, {
          onConflict: 'user_id'
        });

      if (updateError) {
        logStep("Error updating subscription", { error: updateError });
        throw updateError;
      }

      // Log the action
      await supabaseClient.from("admin_audit_log").insert({
        admin_user_id: user.id,
        action_type: "TEST_SKIP_PAYMENT",
        action_description: `Skipped payment checkout for ${user.email} to ${planInfo.plan} (test mode)`,
        target_table: "subscriptions",
        target_id: user.id,
        metadata: { email: user.email, new_plan: planInfo.plan, priceId, billingInterval },
      });

      logStep("Subscription upgraded without payment", { plan: planInfo.plan });

      // Return a special response indicating skip mode
      return corsResponse({ 
        skipped: true, 
        message: `Upgraded to ${planInfo.plan} (payment skipped - test mode)`,
        plan: planInfo.plan
      }, { status: 200 }, adminCorsHeaders);
    }

    // Normal Stripe checkout flow
    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", { 
      apiVersion: "2025-08-27.basil" 
    });

    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    let customerId;
    if (customers.data.length > 0) {
      customerId = customers.data[0].id;
      logStep("Existing customer found", { customerId });
    } else {
      logStep("No existing customer, will create during checkout");
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      customer_email: customerId ? undefined : user.email,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      mode: "subscription",
      success_url: `${req.headers.get("origin")}/widget?checkout=success`,
      cancel_url: `${req.headers.get("origin")}/widget?checkout=canceled`,
    });

    logStep("Checkout session created", { sessionId: session.id, url: session.url });

    return corsResponse({ url: session.url }, { status: 200 }, adminCorsHeaders);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR in create-checkout", { message: errorMessage });
    return corsErrorResponse(errorMessage, 500, adminCorsHeaders);
  }
});
