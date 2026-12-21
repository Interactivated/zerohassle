import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

const logStep = (step: string, details?: unknown) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[CHECK-SUBSCRIPTION] ${step}${detailsStr}`);
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `check-subscription:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Use service-role for subscription upserts; self-update RLS policy has been removed.
  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    logStep("Function started");

    // Authenticate first: an anonymous caller gets 401 whatever the server configuration is.
    const authResult = await requireAuth(req, {
      supabaseClient: supabaseClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[check-subscription] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");
    logStep("Stripe key verified");

    const user = authResult.user;
    if (!user?.email) throw new Error("User not authenticated or email not available");
    logStep("User authenticated", { userId: user.id });

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    
    if (customers.data.length === 0) {
      logStep("No customer found, returning unsubscribed state");
      return corsResponse({ subscribed: false }, { status: 200 }, adminCorsHeaders);
    }

    const customerId = customers.data[0].id;
    logStep("Found Stripe customer", { customerId });

    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: "active",
      limit: 1,
    });
    const hasActiveSub = subscriptions.data.length > 0;
    let productId = null;
    let subscriptionEnd = null;
    let subscriptionStart = null;
    let billingInterval = null;
    let priceId = null;

    if (hasActiveSub) {
      const subscription = subscriptions.data[0];
      subscriptionEnd = subscription.current_period_end 
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null;
      subscriptionStart = subscription.current_period_start
        ? new Date(subscription.current_period_start * 1000).toISOString()
        : null;
      
      const price = subscription.items.data[0].price;
      productId = price.product as string;
      priceId = price.id;
      billingInterval = price.recurring?.interval || null;
      
      logStep("Active subscription found", { 
        subscriptionId: subscription.id, 
        startDate: subscriptionStart,
        endDate: subscriptionEnd,
        billingInterval 
      });
      logStep("Determined subscription product", { productId, priceId, billingInterval });

      // Map price IDs to plan types
      const PRICE_TO_PLAN: Record<string, { plan: string, limit: number }> = {
        'price_1SqYPxIzPLuAYVY4QmsD8Rvj': { plan: 'pro', limit: 3 },  // PRO monthly €20
        'price_1SqYQnIzPLuAYVY4KuEzYkHA': { plan: 'pro', limit: 3 },  // PRO annual €192/year (€16/mo)
        'price_1SqYQtIzPLuAYVY4IVOZ4zFz': { plan: 'plus', limit: 5 }, // PLUS monthly €35
        'price_1SqYQvIzPLuAYVY4CKMq3I3x': { plan: 'plus', limit: 5 }, // PLUS annual €294/year (€24.50/mo)
        // Legacy price IDs for backwards compatibility
        'price_1SJrZnIzPLuAYVY42HjiEdE2': { plan: 'pro', limit: 3 },  // PRO monthly (old)
        'price_1SJrZyIzPLuAYVY4bsMXvpIa': { plan: 'pro', limit: 3 },  // PRO annual (old)
        'price_1SJra9IzPLuAYVY4r2LUsHSe': { plan: 'plus', limit: 5 }, // PLUS monthly (old)
        'price_1SJraMIzPLuAYVY4yuO4A2j4': { plan: 'plus', limit: 5 }, // PLUS annual (old)
        'price_1SJjBGIzPLuAYVY4tJoJI8zj': { plan: 'plus', limit: 5 }, // PLUS (legacy)
      };

      const planInfo = PRICE_TO_PLAN[priceId] || { plan: 'pro', limit: 3 };
      logStep("Mapped plan from price", { priceId, planType: planInfo.plan, widgetLimit: planInfo.limit });

      // Update Supabase subscriptions table
      const { error: upsertError } = await supabaseClient
        .from('subscriptions')
        .upsert({
          user_id: user.id,
          stripe_customer_id: customerId,
          stripe_subscription_id: subscription.id,
          plan_type: planInfo.plan,
          status: 'active',
          widget_limit: planInfo.limit,
          current_period_end: subscriptionEnd,
        }, {
          onConflict: 'user_id'
        });

      if (upsertError) {
        logStep("Error updating subscription in Supabase", { error: upsertError.message });
      } else {
        logStep("Subscription updated in Supabase");
      }
    } else {
      logStep("No active subscription found");
    }

    return corsResponse({
      subscribed: hasActiveSub,
      product_id: productId,
      price_id: priceId,
      subscription_end: subscriptionEnd,
      subscription_start: subscriptionStart,
      billing_interval: billingInterval
    }, { status: 200 }, adminCorsHeaders);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR in check-subscription", { message: errorMessage });
    return corsErrorResponse(errorMessage, 500, adminCorsHeaders);
  }
});
