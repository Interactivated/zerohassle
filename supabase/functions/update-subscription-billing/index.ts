import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireAdminAuth } from "../_shared/auth.ts";

const logStep = (step: string, details?: unknown) => {
  const detailsStr = details ? ` - ${JSON.stringify(details).substring(0, 200)}...` : '';
  console.log(`[UPDATE-SUBSCRIPTION-BILLING] ${step}${detailsStr}`);
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (billing updates are sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `update-subscription-billing:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  // Require admin authentication for billing updates
  const authResult = await requireAdminAuth(req, {
    supabaseClient,
    corsHeaders: adminCorsHeaders,
    logger: (message, context) => {
      console.warn('[update-subscription-billing] Auth warning:', message, context);
    },
  });

  if ('response' in authResult) {
    return authResult.response;
  }

  const adminUser = authResult.user;
  logStep("Authenticated admin (redacted)");

  try {
    logStep("Function started");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");
    logStep("Stripe key verified");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header provided");
    logStep("Authorization header found");

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError) throw new Error(`Authentication error: ${userError.message}`);
    const user = userData.user;
    if (!user?.email) throw new Error("User not authenticated or email not available");
    logStep("User authenticated", { userId: user.id, email: user.email });

    const { newPriceId } = await req.json();
    if (!newPriceId) throw new Error("newPriceId is required");
    logStep("New price ID provided", { newPriceId });

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    
    // Find customer
    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    if (customers.data.length === 0) {
      throw new Error("No Stripe customer found for this user");
    }
    const customerId = customers.data[0].id;
    logStep("Found Stripe customer", { customerId });

    // Find active subscription
    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: "active",
      limit: 1,
    });

    if (subscriptions.data.length === 0) {
      throw new Error("No active subscription found");
    }

    const subscription = subscriptions.data[0];
    const subscriptionItemId = subscription.items.data[0].id;
    logStep("Found active subscription", { 
      subscriptionId: subscription.id,
      currentPriceId: subscription.items.data[0].price.id 
    });

    // Update subscription to new price with prorated billing
    const updatedSubscription = await stripe.subscriptions.update(subscription.id, {
      items: [{
        id: subscriptionItemId,
        price: newPriceId,
      }],
      proration_behavior: 'always_invoice',
    });

    logStep("Subscription updated successfully", {
      subscriptionId: updatedSubscription.id,
      newPriceId: newPriceId,
      currentPeriodEnd: updatedSubscription.current_period_end
    });

    // Update Supabase subscriptions table
    const subscriptionEnd = updatedSubscription.current_period_end 
      ? new Date(updatedSubscription.current_period_end * 1000).toISOString()
      : null;

    const { error: upsertError } = await supabaseClient
      .from('subscriptions')
      .upsert({
        user_id: user.id,
        stripe_customer_id: customerId,
        stripe_subscription_id: subscription.id,
        plan_type: 'pro', // This should be determined from the price
        status: 'active',
        widget_limit: 3,
        current_period_end: subscriptionEnd,
      }, {
        onConflict: 'user_id'
      });

    if (upsertError) {
      logStep("Error updating subscription in Supabase", { error: upsertError });
    } else {
      logStep("Subscription updated in Supabase");
    }

    return new Response(JSON.stringify({
      success: true,
      subscription_id: updatedSubscription.id,
      current_period_end: subscriptionEnd,
    }), {
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR in update-subscription-billing", { message: errorMessage });
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
