import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { cronAuthHeaders } from "../_shared/internal-auth.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));
const TRIAL_DAYS = 3;

const logStep = (step: string, details?: unknown) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[ADMIN-TEST-ACTIONS] ${step}${detailsStr}`);
};

// Generate warning email for trials ending soon
const generateWarningEmail = (displayName: string, daysLeft: number) => {
  const urgencyText = daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
  const urgencyColor = daysLeft === 1 ? "#dc2626" : daysLeft === 2 ? "#ea580c" : "#7c3aed";
  
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Trial Ending Soon - ZeroHassle AI</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: linear-gradient(135deg, ${urgencyColor} 0%, #22C55E 100%); padding: 40px 30px; text-align: center;">
              <div style="margin-bottom: 20px;">
                <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700;">Your Trial Ends ${urgencyText.charAt(0).toUpperCase() + urgencyText.slice(1)}</h1>
              <p style="margin: 10px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 16px;">${daysLeft} day${daysLeft > 1 ? 's' : ''} remaining</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hi ${displayName},
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                Your ${TRIAL_DAYS}-day free trial of ZeroHassle AI is ending <strong>${urgencyText}</strong>. Don't lose access to your Pro features!
              </p>
              
              <div style="background-color: #fef3c7; border-left: 4px solid ${urgencyColor}; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">⚠️ What you'll lose after your trial:</h2>
                <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
                  <li>Extra widgets (you'll be limited to 1)</li>
                  <li>Ticketing system</li>
                  <li>Live chat support</li>
                  <li>Custom branding</li>
                </ul>
              </div>
              
              <div style="background-color: #f0fdf4; border-radius: 8px; padding: 20px; margin-bottom: 20px;">
                <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">✓ Upgrade to Pro (€20/month) and keep:</h2>
                <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
                  <li>Up to 3 AI chat widgets</li>
                  <li>50-page website crawl</li>
                  <li>Ticketing & live chat</li>
                  <li>1 support admin</li>
                  <li>Basic analytics</li>
                  <li>Google Drive integration</li>
                </ul>
              </div>
              
              <div style="background-color: #ede9fe; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">👑 Or go Plus (€35/month) for even more:</h2>
                <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
                  <li>Up to 5 AI chat widgets</li>
                  <li>Unlimited website crawl</li>
                  <li>5 support admins</li>
                  <li>Advanced analytics</li>
                  <li>White-label (no branding)</li>
                  <li>E-commerce support</li>
                </ul>
                <p style="margin: 10px 0 0; color: #6b7280; font-size: 12px;">Save 30% with annual billing!</p>
              </div>
              
              <div style="text-align: center; margin: 30px 0;">
                <a href="https://zerohassle.ai/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Choose Your Plan</a>
              </div>
              
              <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
                Questions? Reply to this email and we'll help you out.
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
};

// Generate expired email
const generateExpiredEmail = (displayName: string) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Trial Ended - ZeroHassle AI</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 40px 30px; text-align: center;">
              <div style="margin-bottom: 20px;">
                <img src="https://zerohassle.ai/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700;">Your Trial Has Ended</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
                Hi ${displayName},
              </p>
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                Your ${TRIAL_DAYS}-day free trial of ZeroHassle AI has ended. Your account has been downgraded to the Free plan.
              </p>
              
              <div style="background-color: #f9fafb; border-radius: 8px; padding: 25px; margin-bottom: 25px;">
                <h2 style="margin: 0 0 15px; color: #111827; font-size: 18px; font-weight: 600;">What's changed?</h2>
                <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
                  <li>You now have access to <strong>1 widget</strong> (extra widgets have been disabled)</li>
                  <li>Ticketing & live chat support has been disabled</li>
                  <li>Website crawl limited to basic features</li>
                </ul>
              </div>
              
              <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
                Want to keep all your Pro features? Upgrade now for just <strong>€20/month</strong> to continue using ticketing, live chat, and more widgets.
              </p>
              
              <div style="text-align: center; margin: 30px 0;">
                <a href="https://zerohassle.ai/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Upgrade to Pro</a>
              </div>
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

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    logStep("Function started");

    // Verify admin role
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("No authorization header");
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError || !userData.user) {
      throw new Error("Invalid token");
    }

    // Check admin role
    const { data: roleData, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (roleError || !roleData) {
      throw new Error("Admin access required");
    }

    logStep("Admin verified", { userId: userData.user.id });

    const { action, email, priceId, billingInterval, targetPlan } = await req.json();
    logStep("Action requested", { action, email });

    switch (action) {
      case "send_test_trial_emails": {
        if (!email) {
          throw new Error("Email is required for send_test_trial_emails action");
        }

        const displayName = email.split("@")[0];
        const emailsSent: string[] = [];

        // Send 3-day warning
        try {
          await resend.emails.send({
            from: "ZeroHassle AI <noreply@zerohassle.ai>",
            to: [email],
            subject: "[TEST] Your ZeroHassle AI trial ends in 3 days",
            html: generateWarningEmail(displayName, 3),
          });
          emailsSent.push("3-day warning");
          logStep("Sent 3-day warning email", { email });
        } catch (e) {
          logStep("Failed to send 3-day warning", { error: String(e) });
        }

        // Send 2-day warning
        try {
          await resend.emails.send({
            from: "ZeroHassle AI <noreply@zerohassle.ai>",
            to: [email],
            subject: "[TEST] Your ZeroHassle AI trial ends in 2 days",
            html: generateWarningEmail(displayName, 2),
          });
          emailsSent.push("2-day warning");
          logStep("Sent 2-day warning email", { email });
        } catch (e) {
          logStep("Failed to send 2-day warning", { error: String(e) });
        }

        // Send 1-day warning (most urgent)
        try {
          await resend.emails.send({
            from: "ZeroHassle AI <noreply@zerohassle.ai>",
            to: [email],
            subject: "[TEST] ⚠️ Your ZeroHassle AI trial ends tomorrow!",
            html: generateWarningEmail(displayName, 1),
          });
          emailsSent.push("1-day warning");
          logStep("Sent 1-day warning email", { email });
        } catch (e) {
          logStep("Failed to send 1-day warning", { error: String(e) });
        }

        // Send expired email
        try {
          await resend.emails.send({
            from: "ZeroHassle AI <noreply@zerohassle.ai>",
            to: [email],
            subject: "[TEST] Your ZeroHassle AI trial has ended",
            html: generateExpiredEmail(displayName),
          });
          emailsSent.push("trial expired");
          logStep("Sent trial expired email", { email });
        } catch (e) {
          logStep("Failed to send expired email", { error: String(e) });
        }

        // Log the action
        await supabase.from("admin_audit_log").insert({
          admin_user_id: userData.user.id,
          action_type: "SEND_TEST_EMAILS",
          action_description: `Sent test trial emails to ${email}`,
          target_table: "subscriptions",
          metadata: { email, emailsSent },
        });

        return new Response(
          JSON.stringify({ 
            success: true, 
            message: `Sent ${emailsSent.length} test emails to ${email}`,
            emailsSent 
          }),
          { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      case "reset_trial": {
        if (!email) {
          throw new Error("Email is required for reset_trial action");
        }

        // Find user by email
        const { data: authUser } = await supabase.auth.admin.listUsers();
        const targetUser = authUser?.users?.find(u => u.email === email);
        
        if (!targetUser) {
          throw new Error(`User not found: ${email}`);
        }

        // Reset trial
        const trialEndsAt = new Date();
        trialEndsAt.setDate(trialEndsAt.getDate() + 30); // 30-day trial

        const { error: updateError } = await supabase
          .from("subscriptions")
          .update({
            plan_type: "trial",
            trial_ends_at: trialEndsAt.toISOString(),
            status: "active",
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", targetUser.id);

        if (updateError) throw updateError;

        // Log the action
        await supabase.from("admin_audit_log").insert({
          admin_user_id: userData.user.id,
          action_type: "RESET_TRIAL",
          action_description: `Reset trial for user ${email}`,
          target_table: "subscriptions",
          target_id: targetUser.id,
          metadata: { email, new_trial_ends_at: trialEndsAt.toISOString() },
        });

        logStep("Trial reset successful", { email, trialEndsAt });

        return new Response(
          JSON.stringify({ success: true, message: `Trial reset for ${email}` }),
          { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      case "trigger_trial_check": {
        // Invoke the check-trial-expiration function
        const { error } = await supabase.functions.invoke("check-trial-expiration");
        if (error) throw error;

        logStep("Trial check triggered");

        return new Response(
          JSON.stringify({ success: true, message: "Trial check triggered" }),
          { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      case "trigger_daily_recap": {
        // Invoke the send-daily-recap function
        const { error } = await supabase.functions.invoke("send-daily-recap", { headers: cronAuthHeaders() });
        if (error) throw error;

        logStep("Daily recap triggered");

        return new Response(
          JSON.stringify({ success: true, message: "Daily recap triggered" }),
          { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      case "skip_payment_upgrade": {
        if (!email) {
          throw new Error("Email is required for skip_payment_upgrade action");
        }

        // Check if test mode with skip_payments is enabled
        const { data: settings } = await supabase
          .from("global_settings")
          .select("value")
          .eq("key", "test_mode")
          .single();

        const testMode = settings?.value as { enabled: boolean; skip_payments: boolean } | null;
        
        if (!testMode?.enabled || !testMode?.skip_payments) {
          throw new Error("Skip payments is not enabled in test mode");
        }

        // Find user
        const { data: authUser } = await supabase.auth.admin.listUsers();
        const targetUser = authUser?.users?.find(u => u.email === email);
        
        if (!targetUser) {
          throw new Error(`User not found: ${email}`);
        }

        // Determine plan based on priceId or targetPlan
        let newPlan = targetPlan || "pro";
        let widgetLimit = 3;
        
        if (priceId) {
          if (priceId.includes("plus") || priceId === "price_1RQS1tDKJfcG5yMXeZHJHHcL" || priceId === "price_1RQS27DKJfcG5yMXoeSCFGDU") {
            newPlan = "plus";
            widgetLimit = 5;
          } else if (priceId.includes("pro") || priceId === "price_1RQS0WDKJfcG5yMXgOVPJiHY" || priceId === "price_1RQS17DKJfcG5yMX9zQDgIb4") {
            newPlan = "pro";
            widgetLimit = 3;
          }
        }

        // Upgrade without payment
        const { error: updateError } = await supabase
          .from("subscriptions")
          .update({
            plan_type: newPlan,
            status: "active",
            widget_limit: widgetLimit,
            trial_ends_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", targetUser.id);

        if (updateError) throw updateError;

        // Log the action
        await supabase.from("admin_audit_log").insert({
          admin_user_id: userData.user.id,
          action_type: "TEST_SKIP_PAYMENT",
          action_description: `Skipped payment upgrade for ${email} to ${newPlan} (test mode)`,
          target_table: "subscriptions",
          target_id: targetUser.id,
          metadata: { email, new_plan: newPlan, priceId, billingInterval },
        });

        logStep("Payment skipped, upgraded", { email, newPlan });

        return new Response(
          JSON.stringify({ success: true, message: `Upgraded ${email} to ${newPlan} (payment skipped)` }),
          { headers: { ...adminCorsHeaders, "Content-Type": "application/json" } }
        );
      }

      default:
        throw new Error(`Unknown action: ${action}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR", { message: errorMessage });
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { headers: { ...adminCorsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});