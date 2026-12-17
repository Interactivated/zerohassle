import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { logEmailSuccess, logEmailFailure } from "../_shared/email-logger.ts";
import { adminCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

// Trial period configuration
const TRIAL_DAYS = 30;

const emailWrapper = (headerBg: string, headerContent: string, bodyContent: string) => `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ZeroHassle AI</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
    <tr>
      <td style="padding: 40px 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <tr>
            <td style="background: ${headerBg}; padding: 32px 30px; text-align: center;">
              <div style="margin-bottom: 16px;">
                <img src="https://your-domain.example/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              ${headerContent}
            </td>
          </tr>
          <tr>
            <td style="padding: 40px 30px;">
              ${bodyContent}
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

// EMAIL 1: 7 days before expiration — friendly, informational tone
const generate7DayWarningEmail = (displayName: string) => {
  const headerBg = "linear-gradient(135deg, #7c3aed 0%, #22C55E 100%)";
  const headerContent = `
    <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Your Trial Ends in 1 Week</h1>
    <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">7 days remaining</p>
  `;
  const bodyContent = `
    <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
      Hi ${displayName},
    </p>
    <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
      Just a quick heads-up — your <strong>${TRIAL_DAYS}-day free trial</strong> of ZeroHassle AI wraps up in <strong>one week</strong>. We hope you've been enjoying the full suite of features!
    </p>
    
    <div style="background-color: #f0fdf4; border-radius: 8px; padding: 20px; margin-bottom: 20px;">
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">🎯 Here's what you've had access to:</h2>
      <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
        <li>Unlimited AI chat widgets</li>
        <li>Full ticketing & live chat support</li>
        <li>Advanced analytics & reporting</li>
        <li>Custom branding & white-label options</li>
        <li>E-commerce integration</li>
      </ul>
    </div>
    
    <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
      Take a moment to explore any features you haven't tried yet. When you're ready, upgrading takes just a minute — plans start at <strong>€20/month</strong>.
    </p>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="https://your-domain.example/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Explore Plans</a>
    </div>
    
    <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
      No rush — you still have a full week. Questions? Just reply to this email.
    </p>
  `;
  return emailWrapper(headerBg, headerContent, bodyContent);
};

// EMAIL 2: 3 days before expiration — urgency building, feature comparison
const generate3DayWarningEmail = (displayName: string) => {
  const headerBg = "linear-gradient(135deg, #ea580c 0%, #22C55E 100%)";
  const headerContent = `
    <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Only 3 Days Left on Your Trial</h1>
    <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">Your access to Pro features ends soon</p>
  `;
  const bodyContent = `
    <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
      Hi ${displayName},
    </p>
    <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
      Your ZeroHassle AI trial expires in <strong>3 days</strong>. After that, your account will be downgraded to the Free plan. Here's exactly what changes:
    </p>
    
    <div style="background-color: #fef3c7; border-left: 4px solid #ea580c; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">⚠️ What you'll lose on the Free plan:</h2>
      <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
        <li>Extra widgets (limited to 1 widget only)</li>
        <li>Ticketing system & live chat</li>
        <li>Custom branding & white-label</li>
        <li>Advanced analytics</li>
        <li>E-commerce product support</li>
      </ul>
    </div>
    
    <div style="background-color: #f0fdf4; border-radius: 8px; padding: 20px; margin-bottom: 20px;">
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">✓ Pro — €20/month</h2>
      <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
        <li>Up to 3 AI chat widgets</li>
        <li>50-page website crawl</li>
        <li>Ticketing & live chat</li>
        <li>1 support admin</li>
        <li>Google Drive integration</li>
      </ul>
    </div>
    
    <div style="background-color: #ede9fe; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
      <h2 style="margin: 0 0 10px; color: #111827; font-size: 16px; font-weight: 600;">👑 Plus — €35/month</h2>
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
      <a href="https://your-domain.example/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Choose Your Plan</a>
    </div>
    
    <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
      Questions? Reply to this email and we'll help you find the right plan.
    </p>
  `;
  return emailWrapper(headerBg, headerContent, bodyContent);
};

// EMAIL 3: 1 day before expiration — final urgent call to action
const generate1DayWarningEmail = (displayName: string) => {
  const headerBg = "linear-gradient(135deg, #dc2626 0%, #ea580c 100%)";
  const headerContent = `
    <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">⏰ Your Trial Ends Tomorrow</h1>
    <p style="margin: 8px 0 0; color: rgba(255, 255, 255, 0.9); font-size: 14px;">Last chance to keep your Pro features</p>
  `;
  const bodyContent = `
    <p style="margin: 0 0 20px; color: #374151; font-size: 16px; line-height: 1.6;">
      Hi ${displayName},
    </p>
    <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
      This is your <strong>final reminder</strong> — your ZeroHassle AI trial ends <strong>tomorrow</strong>. After that, your account will automatically move to the Free plan and you'll lose access to your current features.
    </p>
    
    <div style="background-color: #fef2f2; border-left: 4px solid #dc2626; border-radius: 8px; padding: 20px; margin-bottom: 25px;">
      <h2 style="margin: 0 0 10px; color: #991b1b; font-size: 16px; font-weight: 600;">🚨 Tomorrow you will lose:</h2>
      <ul style="margin: 0; padding-left: 20px; color: #374151; font-size: 14px; line-height: 1.8;">
        <li><strong>All extra widgets</strong> — only 1 will remain active</li>
        <li><strong>Ticketing system</strong> — existing tickets stay but you can't manage them</li>
        <li><strong>Live chat</strong> — visitors won't be able to reach your team</li>
        <li><strong>Custom branding</strong> — ZeroHassle branding will appear</li>
        <li><strong>Analytics</strong> — no more insights into your support performance</li>
      </ul>
    </div>
    
    <p style="margin: 0 0 25px; color: #374151; font-size: 16px; line-height: 1.6;">
      Upgrade now to keep everything running smoothly. It takes less than a minute:
    </p>
    
    <div style="text-align: center; margin: 30px 0;">
      <a href="https://your-domain.example/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 8px; font-weight: 700; font-size: 18px; box-shadow: 0 4px 12px rgba(220, 38, 38, 0.3);">Upgrade Now — Keep Your Features</a>
    </div>
    
    <p style="margin: 25px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6; text-align: center;">
      Need help deciding? Reply to this email — we respond within hours.
    </p>
  `;
  return emailWrapper(headerBg, headerContent, bodyContent);
};

// Legacy wrapper for compatibility — routes to the correct template
const generateWarningEmail = (displayName: string, daysLeft: number) => {
  if (daysLeft >= 7) return generate7DayWarningEmail(displayName);
  if (daysLeft >= 3) return generate3DayWarningEmail(displayName);
  return generate1DayWarningEmail(displayName);
};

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
            <td style="background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); padding: 32px 30px; text-align: center;">
              <div style="margin-bottom: 16px;">
                <img src="https://your-domain.example/images/zerohassle-logo-light.png" alt="ZeroHassle AI" style="height: 240px; width: auto;" />
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">Your Trial Has Ended</h1>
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
                <a href="https://your-domain.example/widget?tab=subscription" style="display: inline-block; background: linear-gradient(135deg, #1E3A8A 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 16px;">Upgrade to Pro</a>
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

serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `check-trial-expiration:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  console.log("[check-trial-expiration] Starting trial expiration check");

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );

    const authResult = await requireAdminAuth(req, {
      supabaseClient: supabaseAdmin,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[check-trial-expiration] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;
    console.log('[check-trial-expiration] Admin authenticated:', adminUser.id);

    const now = new Date();
    // For 30-day trial: send warnings at 7 days, 3 days, and 1 day remaining
    const oneDayFromNow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    // Find trials expiring in 3, 2, or 1 days for warnings
    // Look for subscriptions where trial_ends_at is in the future (regardless of plan_type)
    // This handles both "trial" plan_type and "free" users who were given a trial period
    const { data: trialsNeedingWarning, error: warningError } = await supabaseAdmin
      .from("subscriptions")
      .select("id, user_id, plan_type, trial_ends_at, updated_at, created_at")
      .gte("trial_ends_at", now.toISOString())
      .in("plan_type", ["trial", "free"]); // Include free users with active trials

    if (warningError) {
      console.error("[check-trial-expiration] Error fetching trials for warnings:", warningError);
    }

    let warningsSent = 0;

    // Helper function to check if user is support-agent-only (no owned/assigned widgets)
    const isSupportAgentOnly = async (userId: string): Promise<boolean> => {
      // Check if user owns any widgets
      const { data: ownedWidgets } = await supabaseAdmin
        .from("widget_configurations")
        .select("id")
        .eq("owner_user_id", userId)
        .limit(1);
      
      if (ownedWidgets && ownedWidgets.length > 0) return false;
      
      // Check if user is assigned to any widgets (not just agent)
      const { data: assignedWidgets } = await supabaseAdmin
        .from("user_widget_assignments")
        .select("id")
        .eq("user_id", userId)
        .limit(1);
      
      if (assignedWidgets && assignedWidgets.length > 0) return false;
      
      // Check if user is a support agent
      const { data: agentRecords } = await supabaseAdmin
        .from("support_agents")
        .select("id")
        .eq("user_id", userId)
        .limit(1);
      
      // User is support-agent-only if they have agent records but no owned/assigned widgets
      return !!(agentRecords && agentRecords.length > 0);
    };

    // Send warning emails for trials expiring soon
    if (trialsNeedingWarning) {
      for (const subscription of trialsNeedingWarning) {
        // Skip support-agent-only users - they shouldn't receive trial warnings
        const isAgentOnly = await isSupportAgentOnly(subscription.user_id);
        if (isAgentOnly) {
          console.log(`[check-trial-expiration] Skipping trial warning for support-agent-only user ${subscription.user_id}`);
          continue;
        }
        
        const trialEnds = new Date(subscription.trial_ends_at);
        const subscriptionCreated = new Date(subscription.created_at);
        const lastUpdated = new Date(subscription.updated_at);
        
        // Check if updated_at differs from created_at - this means a warning was already sent
        const warningAlreadySent = Math.abs(lastUpdated.getTime() - subscriptionCreated.getTime()) > 1000; // More than 1 second difference
        const hoursSinceUpdate = (now.getTime() - lastUpdated.getTime()) / (1000 * 60 * 60);
        
        // Calculate which "day bucket" the trial is in
        const msUntilExpiry = trialEnds.getTime() - now.getTime();
        const hoursUntilExpiry = msUntilExpiry / (1000 * 60 * 60);
        
        let daysLeft = 0;
        
        // Check if trial ends within 1 day (but not expired yet) - always send 1-day warning
        if (hoursUntilExpiry <= 24 && hoursUntilExpiry > 0) {
          if (!warningAlreadySent || hoursSinceUpdate > 20) {
            daysLeft = 1;
          }
        }
        // Check if trial ends within 3 days - send 3-day warning
        else if (hoursUntilExpiry <= 72 && hoursUntilExpiry > 24) {
          if (!warningAlreadySent || hoursSinceUpdate > 20) {
            daysLeft = 3;
          }
        }
        // Check if trial ends within 7 days - send 7-day warning
        else if (hoursUntilExpiry <= 168 && hoursUntilExpiry > 72) {
          if (!warningAlreadySent || hoursSinceUpdate > 20) {
            daysLeft = 7;
          }
        }

        if (daysLeft > 0) {
          // Get user email
          const { data: userData } = await supabaseAdmin.auth.admin.getUserById(subscription.user_id);
          
          if (userData?.user?.email) {
            const userEmail = userData.user.email;
            const displayName = userData.user.user_metadata?.name || userEmail.split("@")[0];

            const emailSubject = daysLeft === 1 
              ? "⏰ Your ZeroHassle AI trial ends tomorrow!" 
              : daysLeft === 3 
                ? "⚠️ Only 3 days left on your ZeroHassle AI trial"
                : "Your ZeroHassle AI trial ends in 1 week";
            
            try {
              const emailResult = await resend.emails.send({
                from: "ZeroHassle AI <noreply@example.com>",
                to: [userEmail],
                subject: emailSubject,
                html: generateWarningEmail(displayName, daysLeft),
              });

              // Log successful email delivery
              await logEmailSuccess(
                supabaseAdmin,
                'check-trial-expiration',
                `trial_warning_${daysLeft}day`,
                userEmail,
                emailSubject,
                (emailResult as any)?.data?.id,
                { userId: subscription.user_id, metadata: { daysLeft } }
              );

              // Update the subscription to track that we sent a warning
              await supabaseAdmin
                .from("subscriptions")
                .update({ updated_at: now.toISOString() })
                .eq("id", subscription.id);

              console.log(`[check-trial-expiration] Sent ${daysLeft}-day warning email to ${userEmail}`);
              warningsSent++;
            } catch (emailError: any) {
              // Log failed email delivery
              await logEmailFailure(
                supabaseAdmin,
                'check-trial-expiration',
                `trial_warning_${daysLeft}day`,
                userEmail,
                emailSubject,
                emailError?.message || String(emailError),
                { userId: subscription.user_id, metadata: { daysLeft } }
              );
              console.error(`[check-trial-expiration] Failed to send warning email to ${userEmail}:`, emailError);
            }
          }
        }
      }
    }

    // Find expired trials - look for subscriptions where trial_ends_at has passed
    // Include "free" users who had a trial period that has now expired
    const { data: expiredTrials, error: fetchError } = await supabaseAdmin
      .from("subscriptions")
      .select("id, user_id, plan_type, trial_ends_at")
      .in("plan_type", ["trial", "free"]) // Include free users with expired trials
      .lt("trial_ends_at", now.toISOString())
      .not("trial_ends_at", "is", null); // Ensure trial_ends_at is set

    if (fetchError) {
      console.error("[check-trial-expiration] Error fetching expired trials:", fetchError);
      throw fetchError;
    }

    console.log(`[check-trial-expiration] Found ${expiredTrials?.length || 0} expired trials, sent ${warningsSent} warnings`);

    if (!expiredTrials || expiredTrials.length === 0) {
      return new Response(
        JSON.stringify({ success: true, processed: 0, warningsSent, message: "No expired trials found" }),
        { headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    let processed = 0;
    let errors = 0;

    for (const subscription of expiredTrials) {
      try {
        // Skip support-agent-only users - they shouldn't be downgraded or get trial expired emails
        const isAgentOnly = await isSupportAgentOnly(subscription.user_id);
        if (isAgentOnly) {
          console.log(`[check-trial-expiration] Skipping trial expiration for support-agent-only user ${subscription.user_id}`);
          // Still clear trial_ends_at to prevent reprocessing
          await supabaseAdmin
            .from("subscriptions")
            .update({ trial_ends_at: null })
            .eq("id", subscription.id);
          continue;
        }
        
        console.log(`[check-trial-expiration] Processing expired trial for user ${subscription.user_id}, plan_type: ${subscription.plan_type}`);

        // Downgrade to free plan and clear trial_ends_at to prevent reprocessing
        const { error: updateError } = await supabaseAdmin
          .from("subscriptions")
          .update({
            plan_type: "free",
            widget_limit: 1,
            trial_ends_at: null, // Clear to prevent reprocessing
          })
          .eq("id", subscription.id);

        if (updateError) {
          console.error(`[check-trial-expiration] Error updating subscription ${subscription.id}:`, updateError);
          errors++;
          continue;
        }

        // Get user email for notification
        const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(
          subscription.user_id
        );

        if (userError || !userData?.user?.email) {
          console.error(`[check-trial-expiration] Could not get user email`);
          processed++;
          continue;
        }

        const userEmail = userData.user.email;
        const displayName = userData.user.user_metadata?.name || userEmail.split("@")[0];

        // Send trial expired email
        const expiredSubject = "Your ZeroHassle AI trial has ended";
        try {
          const expiredResult = await resend.emails.send({
            from: "ZeroHassle AI <noreply@example.com>",
            to: [userEmail],
            subject: expiredSubject,
            html: generateExpiredEmail(displayName),
          });
          
          // Log successful email delivery
          await logEmailSuccess(
            supabaseAdmin,
            'check-trial-expiration',
            'trial_expired',
            userEmail,
            expiredSubject,
            (expiredResult as any)?.data?.id,
            { userId: subscription.user_id }
          );
          
          console.log(`[check-trial-expiration] Sent trial expiration email`);
        } catch (emailError: any) {
          // Log failed email delivery
          await logEmailFailure(
            supabaseAdmin,
            'check-trial-expiration',
            'trial_expired',
            userEmail,
            expiredSubject,
            emailError?.message || String(emailError),
            { }
          );
          console.error(`[check-trial-expiration] Failed to send email:`, { error: emailError?.message || String(emailError) });
        }

        processed++;
      } catch (error) {
        console.error(`[check-trial-expiration] Error processing subscription:`, { error: error instanceof Error ? error.message : 'Unknown error' });
        errors++;
      }
    }

    console.log(`[check-trial-expiration] Completed: ${processed} processed, ${errors} errors, ${warningsSent} warnings sent`);

    return corsResponse({ 
      success: true, 
      processed, 
      errors,
      warningsSent,
      message: `Processed ${processed} expired trials, sent ${warningsSent} warning emails` 
    }, {}, adminCorsHeaders);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[check-trial-expiration] Error:", { error: errorMessage });
    return corsErrorResponse(errorMessage, 500, adminCorsHeaders);
  }
});
