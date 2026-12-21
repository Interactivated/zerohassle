import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { logEmailSuccess, logEmailFailure } from "../_shared/email-logger.ts";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { requireCronOrAdmin } from "../_shared/internal-auth.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

const logStep = (step: string, details?: unknown) => {
  console.log(`[send-renewal-reminder] ${step}${details ? ` - ${JSON.stringify(details)}` : ""}`);
};

const PLAN_INFO: Record<string, {
  name: string;
  monthlyPrice: number;
  annualPrice: number;
  annualTotal: number;
  features: string[];
}> = {
  pro: {
    name: "Pro",
    monthlyPrice: 20,
    annualPrice: 16,
    annualTotal: 192,
    features: [
      "Up to 3 AI chat widgets",
      "50-page website crawl for knowledge",
      "Full ticketing & live chat support",
      "Google Drive integration",
      "Basic analytics & reporting",
    ],
  },
  plus: {
    name: "Plus",
    monthlyPrice: 35,
    annualPrice: 24.50,
    annualTotal: 294,
    features: [
      "Up to 5 AI chat widgets",
      "Unlimited website crawl",
      "Advanced analytics & reporting",
      "White-label (no ZeroHassle branding)",
      "Up to 5 support admins",
      "E-commerce product support",
      "Priority email support",
    ],
  },
};

function generateRenewalReminderEmail(
  displayName: string,
  planType: string,
  billingInterval: string,
  amount: string,
  renewalDate: string,
): string {
  const plan = PLAN_INFO[planType] || PLAN_INFO.pro;
  const featuresHtml = plan.features
    .map((f) => `<li>${f}</li>`)
    .join("");

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Upcoming Renewal - ZeroHassle AI</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 32px 30px; text-align: center;">
              <div style="margin-bottom: 16px;">
                <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Upcoming Subscription Renewal</h1>
              <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">Your ${plan.name} plan renews tomorrow</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hi ${displayName},
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                Just a friendly heads-up — your <strong>ZeroHassle AI ${plan.name}</strong> subscription will automatically renew tomorrow.
              </p>

              <div style="background-color: #f0f9ff; border-left: 4px solid #1E3A8A; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 12px; color: #111827; font-size: 16px; font-weight: 600;">📋 Renewal Details</h2>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width: 100%;">
                  <tr>
                    <td style="padding: 6px 0; color: #6b7280; font-size: 14px;">Plan</td>
                    <td style="padding: 6px 0; color: #111827; font-size: 14px; font-weight: 600; text-align: right;">${plan.name}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #6b7280; font-size: 14px;">Billing cycle</td>
                    <td style="padding: 6px 0; color: #111827; font-size: 14px; font-weight: 600; text-align: right;">${billingInterval === "year" ? "Annual" : "Monthly"}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #6b7280; font-size: 14px;">Amount</td>
                    <td style="padding: 6px 0; color: #111827; font-size: 14px; font-weight: 600; text-align: right;">${amount}</td>
                  </tr>
                  <tr>
                    <td style="padding: 6px 0; color: #6b7280; font-size: 14px;">Renewal date</td>
                    <td style="padding: 6px 0; color: #111827; font-size: 14px; font-weight: 600; text-align: right;">${renewalDate}</td>
                  </tr>
                </table>
              </div>

              <div style="background-color: #f0fdf4; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">✅ What you continue to enjoy with ${plan.name}:</h2>
                <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
                  ${featuresHtml}
                </ul>
              </div>

              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                No action is needed — your subscription renews automatically. If you'd like to make any changes to your plan or billing, you can do so from your account settings.
              </p>

              <div style="text-align: center; margin: 30px 0;">
                <a href="https://zerohassle.ai/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Manage Subscription</a>
              </div>

              <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
                Questions about your subscription? Reply to this email and we'll help.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f9fafb; padding: 25px 30px; border-top: 1px solid #e5e7eb;">
              <p style="margin: 0; color: #9ca3af; font-size: 13px; text-align: center;">
                © ${new Date().getFullYear()} ZeroHassle AI. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );

  // Scheduled job: only the cron secret (or an administrator) may run it.
  const access = await requireCronOrAdmin(req, supabaseAdmin, adminCorsHeaders);
  if ("response" in access) return access.response;

  logStep("Starting renewal reminder check");

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });

    // Find all paid subscriptions with a Stripe subscription ID
    const { data: paidSubs, error: subError } = await supabaseAdmin
      .from("subscriptions")
      .select("id, user_id, plan_type, stripe_subscription_id, stripe_customer_id")
      .in("plan_type", ["pro", "plus"])
      .eq("status", "active")
      .not("stripe_subscription_id", "is", null);

    if (subError) {
      throw new Error(`Failed to fetch subscriptions: ${subError.message}`);
    }

    logStep("Found paid subscriptions", { count: paidSubs?.length ?? 0 });

    if (!paidSubs || paidSubs.length === 0) {
      return new Response(JSON.stringify({ message: "No paid subscriptions found", sent: 0 }), {
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      });
    }

    const now = Math.floor(Date.now() / 1000);
    const oneDayFromNow = now + 24 * 60 * 60;
    const twoDaysFromNow = now + 2 * 24 * 60 * 60;

    let remindersSent = 0;
    let errors = 0;

    for (const sub of paidSubs) {
      try {
        // Fetch the Stripe subscription to get exact renewal date
        const stripeSub = await stripe.subscriptions.retrieve(sub.stripe_subscription_id!);

        if (stripeSub.status !== "active") {
          logStep("Skipping non-active Stripe subscription", { subId: stripeSub.id, status: stripeSub.status });
          continue;
        }

        const renewalTimestamp = stripeSub.current_period_end;

        // Check if renewal is between 24-48 hours from now (i.e., "tomorrow")
        if (renewalTimestamp < oneDayFromNow || renewalTimestamp > twoDaysFromNow) {
          continue;
        }

        logStep("Subscription renewing tomorrow", {
          userId: sub.user_id,
          plan: sub.plan_type,
          renewsAt: new Date(renewalTimestamp * 1000).toISOString(),
        });

        // Get user email
        const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(sub.user_id);
        if (userError || !userData?.user?.email) {
          logStep("Could not fetch user email", { userId: sub.user_id, error: userError?.message });
          errors++;
          continue;
        }

        const email = userData.user.email;
        const displayName = userData.user.user_metadata?.full_name
          || userData.user.user_metadata?.name
          || email.split("@")[0];

        // Check if we already sent a renewal reminder for this period
        const { data: existingLog } = await supabaseAdmin
          .from("email_delivery_logs")
          .select("id")
          .eq("email_type", "renewal_reminder")
          .eq("user_id", sub.user_id)
          .eq("status", "sent")
          .gte("created_at", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString())
          .limit(1);

        if (existingLog && existingLog.length > 0) {
          logStep("Already sent renewal reminder recently", { userId: sub.user_id });
          continue;
        }

        // Determine billing details from Stripe
        const priceItem = stripeSub.items.data[0];
        const interval = priceItem?.price?.recurring?.interval || "month";
        const unitAmount = priceItem?.price?.unit_amount || 0;
        const currency = (priceItem?.price?.currency || "eur").toUpperCase();
        const currencySymbol = currency === "EUR" ? "€" : currency === "USD" ? "$" : currency;
        const amountFormatted = `${currencySymbol}${(unitAmount / 100).toFixed(2)}`;
        const renewalDate = new Date(renewalTimestamp * 1000).toLocaleDateString("en-GB", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
        });

        const subject = `Your ZeroHassle AI ${PLAN_INFO[sub.plan_type]?.name || "Pro"} plan renews tomorrow — ${amountFormatted}`;
        const html = generateRenewalReminderEmail(displayName, sub.plan_type, interval, amountFormatted, renewalDate);

        const emailResult = await resend.emails.send({
          from: "ZeroHassle AI <noreply@zerohassle.ai>",
          to: [email],
          subject,
          html,
        });

        if (emailResult.error) {
          logStep("Failed to send renewal reminder", { userId: sub.user_id, error: emailResult.error });
          await logEmailFailure(
            supabaseAdmin,
            "send-renewal-reminder",
            "renewal_reminder",
            email,
            subject,
            JSON.stringify(emailResult.error),
            { userId: sub.user_id },
          );
          errors++;
          continue;
        }

        logStep("Renewal reminder sent", { userId: sub.user_id, email });
        await logEmailSuccess(
          supabaseAdmin,
          "send-renewal-reminder",
          "renewal_reminder",
          email,
          subject,
          emailResult.data?.id,
          { userId: sub.user_id },
        );

        remindersSent++;
      } catch (innerErr) {
        logStep("Error processing subscription", {
          subId: sub.id,
          error: innerErr instanceof Error ? innerErr.message : String(innerErr),
        });
        errors++;
      }
    }

    logStep("Completed", { remindersSent, errors, total: paidSubs.length });

    return new Response(
      JSON.stringify({ message: "Renewal reminder check complete", remindersSent, errors }),
      { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    logStep("FATAL ERROR", { message: errorMsg });
    return new Response(JSON.stringify({ error: errorMsg }), {
      headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
