import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAuth } from "../_shared/auth.ts";

const logStep = (step: string, details?: unknown) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[CHANGE-SUBSCRIPTION-PLAN] ${step}${detailsStr}`);
};

// Price ID to plan mapping
const PRICE_TO_PLAN: Record<string, { plan: string; limit: number }> = {
  // Current price IDs
  'price_1SqYPxIzPLuAYVY4QmsD8Rvj': { plan: 'pro', limit: 3 },
  'price_1SqYQnIzPLuAYVY4KuEzYkHA': { plan: 'pro', limit: 3 },
  'price_1SqYQtIzPLuAYVY4IVOZ4zFz': { plan: 'plus', limit: 5 },
  'price_1SqYQvIzPLuAYVY4CKMq3I3x': { plan: 'plus', limit: 5 },
  // Legacy price IDs
  'price_1SJrZnIzPLuAYVY42HjiEdE2': { plan: 'pro', limit: 3 },
  'price_1SJrZyIzPLuAYVY4bsMXvpIa': { plan: 'pro', limit: 3 },
  'price_1SJra9IzPLuAYVY4r2LUsHSe': { plan: 'plus', limit: 5 },
  'price_1SJraMIzPLuAYVY4yuO4A2j4': { plan: 'plus', limit: 5 },
  'price_1SJjBGIzPLuAYVY4tJoJI8zj': { plan: 'plus', limit: 5 },
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `change-subscription-plan:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Use service-role for subscription mutations; self-update RLS policy has been removed.
  const supabaseClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    logStep("Function started");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");
    logStep("Stripe key verified");

    const authResult = await requireAuth(req, {
      supabaseClient: supabaseClient,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[change-subscription-plan] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const user = authResult.user;
    if (!user?.email) throw new Error("User not authenticated or email not available");
    logStep("User authenticated", { userId: user.id });

    const { newPriceId, action } = await req.json();
    if (!action) throw new Error("action is required (upgrade, downgrade, or billing_change)");
    if (!['upgrade', 'downgrade', 'billing_change'].includes(action)) {
      throw new Error('Invalid action. Must be upgrade, downgrade, or billing_change');
    }
    logStep("Request params", { action });

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    
    // Check if user has an existing Supabase subscription record
    const { data: existingSubData } = await supabaseClient
      .from('subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    
    // Find Stripe customer
    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    
    // Handle users without Stripe customer (admin-assigned plans, trials, etc.)
    if (customers.data.length === 0 || !existingSubData?.stripe_customer_id) {
      logStep("No Stripe customer found - handling non-Stripe subscription", { 
        hasDbRecord: !!existingSubData,
        currentPlan: existingSubData?.plan_type 
      });
      
      // For users without Stripe subscription, handle plan changes via database
      if (action === 'downgrade') {
        const planInfo = newPriceId ? (PRICE_TO_PLAN[newPriceId] || { plan: 'pro', limit: 3 }) : { plan: 'free', limit: 1 };
        
        const { error: updateError } = await supabaseClient
          .from('subscriptions')
          .update({
            plan_type: planInfo.plan,
            widget_limit: planInfo.limit,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', user.id);
        
        if (updateError) {
          logStep("Error updating subscription", { error: updateError.message });
          throw new Error("Failed to update subscription");
        }
        
        logStep("Non-Stripe subscription downgraded via database", { newPlan: planInfo.plan });
        
        return corsResponse({
          success: true,
          action: 'downgrade',
          new_plan: planInfo.plan,
          widget_limit: planInfo.limit,
          note: 'Plan updated directly (no Stripe subscription)',
        }, {}, adminCorsHeaders);
      } else if (action === 'upgrade') {
        // For upgrades without Stripe, redirect to checkout
        return corsResponse({
          success: false,
          require_checkout: true,
          message: 'Please complete checkout to upgrade your plan',
        }, {}, adminCorsHeaders);
      }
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
      // User has Stripe customer but no active subscription - handle via database for downgrades
      if (action === 'downgrade') {
        const planInfo = newPriceId ? (PRICE_TO_PLAN[newPriceId] || { plan: 'pro', limit: 3 }) : { plan: 'free', limit: 1 };
        
        const { error: updateError } = await supabaseClient
          .from('subscriptions')
          .update({
            plan_type: planInfo.plan,
            widget_limit: planInfo.limit,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', user.id);
        
        if (updateError) throw new Error("Failed to update subscription");
        
        return corsResponse({
          success: true,
          action: 'downgrade',
          new_plan: planInfo.plan,
          widget_limit: planInfo.limit,
        }, {}, adminCorsHeaders);
      }
      throw new Error("No active subscription found. Please start a new subscription.");
    }

    const subscription = subscriptions.data[0];
    const subscriptionItemId = subscription.items.data[0].id;
    const currentPriceId = subscription.items.data[0].price.id;
    logStep("Found active subscription", { 
      subscriptionId: subscription.id,
      currentPriceId
    });

    let updatedSubscription;

    if (action === 'downgrade' && (!newPriceId || newPriceId === '')) {
      // Cancel subscription at period end (downgrade to free)
      updatedSubscription = await stripe.subscriptions.update(subscription.id, {
        cancel_at_period_end: true,
      });
      logStep("Subscription set to cancel at period end", {
        subscriptionId: updatedSubscription.id,
        cancelAt: updatedSubscription.cancel_at
      });

      // Update database to reflect pending cancellation
      const { error: upsertError } = await supabaseClient
        .from('subscriptions')
        .update({
          status: 'canceling',
        })
        .eq('user_id', user.id);

      if (upsertError) {
        logStep("Error updating subscription status", { error: upsertError.message });
      }

      return corsResponse({
        success: true,
        action: 'scheduled_cancellation',
        subscription_id: updatedSubscription.id,
        cancel_at: updatedSubscription.cancel_at ? new Date(updatedSubscription.cancel_at * 1000).toISOString() : null,
        current_period_end: new Date(updatedSubscription.current_period_end * 1000).toISOString(),
      }, {}, adminCorsHeaders);
    }

    if (!newPriceId) throw new Error("newPriceId is required for upgrade or billing change");

    if (action === 'upgrade') {
      // Immediate upgrade with proration
      updatedSubscription = await stripe.subscriptions.update(subscription.id, {
        items: [{
          id: subscriptionItemId,
          price: newPriceId,
        }],
        proration_behavior: 'always_invoice',
      });
      logStep("Subscription upgraded", {
        subscriptionId: updatedSubscription.id,
        newPriceId
      });
    } else if (action === 'downgrade') {
      // Downgrade to a different paid plan at period end
      updatedSubscription = await stripe.subscriptions.update(subscription.id, {
        items: [{
          id: subscriptionItemId,
          price: newPriceId,
        }],
        proration_behavior: 'none',
        billing_cycle_anchor: 'unchanged',
      });
      logStep("Subscription downgraded", {
        subscriptionId: updatedSubscription.id,
        newPriceId
      });
    } else if (action === 'billing_change') {
      // Change billing interval (monthly <-> annual)
      updatedSubscription = await stripe.subscriptions.update(subscription.id, {
        items: [{
          id: subscriptionItemId,
          price: newPriceId,
        }],
        proration_behavior: 'always_invoice',
      });
      logStep("Billing interval changed", {
        subscriptionId: updatedSubscription.id,
        newPriceId
      });
    } else {
      throw new Error(`Invalid action: ${action}`);
    }

    // Update Supabase subscriptions table
    const planInfo = PRICE_TO_PLAN[newPriceId] || { plan: 'pro', limit: 3 };
    const subscriptionEnd = updatedSubscription.current_period_end 
      ? new Date(updatedSubscription.current_period_end * 1000).toISOString()
      : null;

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
      logStep("Error updating subscription in database", { error: upsertError.message });
    } else {
      logStep("Subscription updated in database");
    }

    return corsResponse({
      success: true,
      action,
      new_plan: planInfo.plan,
      widget_limit: planInfo.limit,
      subscription_id: updatedSubscription.id,
      current_period_end: subscriptionEnd,
    }, {}, adminCorsHeaders);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR in change-subscription-plan", { message: errorMessage });
    return corsErrorResponse(errorMessage, 500, adminCorsHeaders);
  }
});