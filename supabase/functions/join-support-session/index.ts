import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { emailSenderFor } from "../_shared/tenantBranding.ts";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

interface JoinSessionRequest {
  sessionId: string;
}

// Simple in-memory rate limiter (resets on cold start, which is acceptable for edge functions)
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 10000; // 10 seconds
const RATE_LIMIT_MAX_REQUESTS = 5; // Max 5 requests per 10 seconds per user+session

function checkRateLimit(userId: string, sessionId: string): { allowed: boolean; retryAfter?: number } {
  const key = `${userId}:${sessionId}`;
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetAt) {
    // New window or expired
    rateLimitMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true };
  }

  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return { allowed: false, retryAfter };
  }

  entry.count++;
  return { allowed: true };
}

// Cleanup old entries periodically (every 100 requests)
let requestCount = 0;
function cleanupRateLimitMap() {
  requestCount++;
  if (requestCount % 100 === 0) {
    const now = Date.now();
    for (const [key, entry] of rateLimitMap.entries()) {
      if (now > entry.resetAt) {
        rateLimitMap.delete(key);
      }
    }
  }
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  cleanupRateLimitMap();

  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { sessionId }: JoinSessionRequest = await req.json();

    if (!sessionId) {
      return new Response(
        JSON.stringify({ error: 'Missing session ID' }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Get user from auth header
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Invalid authentication' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Rate limit check
    const rateLimitResult = checkRateLimit(user.id, sessionId);
    if (!rateLimitResult.allowed) {
      console.log(`Rate limit exceeded for user ${user.id} on session ${sessionId}`);
      return new Response(
        JSON.stringify({ 
          error: 'Too many requests', 
          retryAfter: rateLimitResult.retryAfter 
        }),
        { 
          status: 429, 
          headers: { 
            ...adminCorsHeaders, 
            'Content-Type': 'application/json',
            'Retry-After': String(rateLimitResult.retryAfter || 10)
          } 
        }
      );
    }

    // Get session and verify ownership
    const { data: session, error: sessionError } = await supabase
      .from("support_sessions")
      .select(`
        *,
        widget_configurations!inner(owner_user_id, admin_email, widget_title, domain, ai_name, white_label, brand_name, lead_recipient_email, email_from_name, email_from_address, email_reply_to),
        chat_conversations!inner(id, source_domain)
      `)
      .eq("id", sessionId)
      .maybeSingle();

    if (sessionError || !session) {
      console.error("Session lookup error:", sessionError);
      return new Response(
        JSON.stringify({ error: 'Session not found' }),
        { status: 404, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if user is widget owner
    const isOwner = session.widget_configurations.owner_user_id === user.id;

    // Check if user is a support agent for this widget and get agent name
    let isAgent = false;
    let agentName = "Support Agent";

    const { data: agentData, error: agentError } = await supabase
      .from("support_agents")
      .select("id, name")
      .eq("user_id", user.id)
      .eq("widget_id", session.widget_id)
      .maybeSingle();

    if (!agentError && agentData) {
      isAgent = true;
      agentName = agentData.name || "Support Agent";
    }

    // Check if user is assigned to this widget via user_widget_assignments
    let isAssigned = false;

    const { data: assignmentData, error: assignmentError } = await supabase
      .from("user_widget_assignments")
      .select("id")
      .eq("user_id", user.id)
      .eq("widget_id", session.widget_id)
      .maybeSingle();

    if (!assignmentError && assignmentData) {
      isAssigned = true;
      // For assigned users without an agent record, use a default name
      if (!isAgent) {
        agentName = "Support Team";
      }
    }

    // Check if user is a global admin
    let isAdmin = false;
    const { data: roleRow, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!roleError && roleRow?.role === "admin") {
      isAdmin = true;
      if (!isOwner && !isAgent) {
        agentName = "Admin";
      }
    }

    // If owner, use a default name
    if (isOwner && !isAgent) {
      agentName = "Admin";
    }

    // Verify user is either owner, agent, assigned, or admin
    if (!isOwner && !isAgent && !isAssigned && !isAdmin) {
      console.log(
        "Authorization failed - user:",
        user.id,
        "widget:",
        session.widget_id,
        "isOwner:",
        isOwner,
        "isAgent:",
        isAgent,
        "isAssigned:",
        isAssigned,
        "isAdmin:",
        isAdmin,
      );
      return new Response(JSON.stringify({ error: "Not authorized to join this session" }), {
        status: 403,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log("User authorized to join session:", {
      userId: user.id,
      isOwner,
      isAgent,
      isAssigned,
      isAdmin,
      agentName,
    });

    // Allow joining pending sessions, or rejoining active/resolved sessions
    // If session is already active by same agent, just continue (idempotent)
    // If session was resolved, reopen it to active
    const canJoin = session.status === 'pending' || 
                    session.status === 'active' || 
                    session.status === 'resolved';
    
    if (!canJoin) {
      return new Response(
        JSON.stringify({ error: `Cannot join session with status: ${session.status}` }),
        { status: 400, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Robust idempotency under concurrency:
    // - Multiple "join" calls can happen during push-notification deep links / reloads.
    // - We only send the "joined" system message if THIS request actually transitioned
    //   the session (pending→active, resolved→active) or successfully took over an active session.

    const nowIso = new Date().toISOString();

    const isPending = session.status === 'pending';
    const isResolved = session.status === 'resolved';
    const isActiveTakeoverAttempt = session.status === 'active' && session.admin_user_id !== user.id;

    let didClaimSession = false;

    // Update session to active, but only if the row is still in the expected state.
    if (isPending || isResolved) {
      const updateData: Record<string, unknown> = {
        status: 'active',
        admin_user_id: user.id,
        updated_at: nowIso,
        joined_at: nowIso,
        // Clear resolved_at when reopening (safe to set null even if already null)
        resolved_at: null,
      };

      const { data: updatedRows, error: updateError } = await supabase
        .from('support_sessions')
        .update(updateData)
        .eq('id', sessionId)
        .in('status', ['pending', 'resolved'])
        .select('id');

      if (updateError) {
        console.error('Error updating session:', updateError);
        throw new Error('Failed to join session');
      }

      didClaimSession = (updatedRows?.length ?? 0) > 0;
    } else if (isActiveTakeoverAttempt) {
      const updateData: Record<string, unknown> = {
        status: 'active',
        admin_user_id: user.id,
        updated_at: nowIso,
      };

      const { data: updatedRows, error: updateError } = await supabase
        .from('support_sessions')
        .update(updateData)
        .eq('id', sessionId)
        .eq('status', 'active')
        .neq('admin_user_id', user.id)
        .select('id');

      if (updateError) {
        console.error('Error updating session (takeover):', updateError);
        throw new Error('Failed to join session');
      }

      didClaimSession = (updatedRows?.length ?? 0) > 0;
    } else {
      // Active session already owned by same agent - no-op.
      didClaimSession = false;
    }

    // If we didn't actually claim/takeover the session, do NOT emit a join message.
    const shouldSendJoinMessage = didClaimSession;

    // Fetch conversation history
    const { data: messages, error: messagesError } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", session.conversation_id)
      .order("created_at", { ascending: true });

    if (messagesError) {
      console.error("Error fetching messages:", messagesError);
      throw new Error("Failed to fetch conversation history");
    }

    // Only send join message on fresh join, reopen, or takeover - NOT on page refresh/rejoin
    // PLUS: hard server-side dedupe - check if a join message was already sent in last 60 seconds
    if (shouldSendJoinMessage) {
      // Build the EXACT join message (single line, no trailing content)
      const joinMessageContent = `👋 ${agentName} has joined the chat and will assist you shortly.`;
      const sixtySecondsAgo = new Date(Date.now() - 60000).toISOString();
      
      // Check for ANY recent join messages (not just this agent) to prevent duplicates under race conditions
      // Use exact content match to catch multi-line duplicates that slipped through before
      const { data: recentJoinMessages } = await supabase
        .from("chat_messages")
        .select("id, content")
        .eq("conversation_id", session.conversation_id)
        .eq("role", "assistant")
        .gte("created_at", sixtySecondsAgo)
        .order("created_at", { ascending: false })
        .limit(10);

      // Check if ANY recent message contains "has joined the chat"
      const hasRecentJoinMessage = recentJoinMessages?.some(msg => 
        msg.content.includes("has joined the chat")
      );

      if (hasRecentJoinMessage) {
        console.log("Skipping join message - recent join message detected in last 60 seconds");
      } else {
        console.log("Sending join message:", { isPending, isResolved, isActiveTakeoverAttempt, agentName });
        const { error: insertError } = await supabase
          .from("chat_messages")
          .insert({
            conversation_id: session.conversation_id,
            role: 'assistant',
            content: joinMessageContent, // Single-line, clean content
            is_human_agent: false
          });
        
        if (insertError) {
          console.error("Error inserting join message:", insertError);
        } else {
          console.log("✅ Join message inserted successfully");
        }
      }
    } else {
      console.log("Skipping join message - same agent rejoining active session");
    }

    console.log("Agent joined session:", { sessionId, agentName, isOwner, isAgent });

    // Notify admin if a support agent or assigned user (not the owner) joined
    if ((isAgent || isAssigned) && !isOwner && session.widget_configurations.admin_email) {
      try {
        const resendApiKey = Deno.env.get("RESEND_API_KEY");
        if (resendApiKey) {
          const resend = new Resend(resendApiKey);
          const widgetName = session.widget_configurations.widget_title || session.widget_configurations.domain;
          const sourceDomain = session.chat_conversations?.source_domain || "Unknown";
          
          await resend.emails.send({
            from: emailSenderFor(session.widget_configurations, "ZeroHassle AI <noreply@example.com>").from,
            to: [session.widget_configurations.admin_email],
            subject: `Agent ${agentName} Joined Support Chat - ${widgetName}`,
            html: `
              <!DOCTYPE html>
              <html>
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
              </head>
              <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f4f4f5;">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f4f4f5;">
                  <tr>
                    <td style="padding: 40px 20px;">
                      <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                        <tr>
                          <td style="padding: 40px 40px 30px;">
                            <div style="text-align: center; margin-bottom: 30px;">
                              <span style="display: inline-block; background: linear-gradient(135deg, #ef4444, #dc2626); color: white; padding: 8px 16px; border-radius: 20px; font-size: 14px; font-weight: 600;">
                                🎧 Agent Activity
                              </span>
                            </div>
                            
                            <h1 style="color: #18181b; font-size: 24px; font-weight: 700; text-align: center; margin: 0 0 20px;">
                              Support Agent Joined Chat
                            </h1>
                            
                            <p style="color: #71717a; font-size: 16px; line-height: 1.6; text-align: center; margin: 0 0 30px;">
                              A support agent has picked up a customer chat session.
                            </p>
                            
                            <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #f9fafb; border-radius: 8px; margin-bottom: 30px;">
                              <tr>
                                <td style="padding: 20px;">
                                  <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                                    <tr>
                                      <td style="padding: 8px 0;">
                                        <span style="color: #71717a; font-size: 14px;">Agent:</span>
                                        <span style="color: #18181b; font-size: 14px; font-weight: 600; float: right;">${agentName}</span>
                                      </td>
                                    </tr>
                                    <tr>
                                      <td style="padding: 8px 0; border-top: 1px solid #e4e4e7;">
                                        <span style="color: #71717a; font-size: 14px;">Widget:</span>
                                        <span style="color: #18181b; font-size: 14px; float: right;">${widgetName}</span>
                                      </td>
                                    </tr>
                                    <tr>
                                      <td style="padding: 8px 0; border-top: 1px solid #e4e4e7;">
                                        <span style="color: #71717a; font-size: 14px;">Visitor From:</span>
                                        <span style="color: #18181b; font-size: 14px; float: right;">${sourceDomain}</span>
                                      </td>
                                    </tr>
                                    <tr>
                                      <td style="padding: 8px 0; border-top: 1px solid #e4e4e7;">
                                        <span style="color: #71717a; font-size: 14px;">Joined At:</span>
                                        <span style="color: #18181b; font-size: 14px; float: right;">${new Date().toLocaleString()}</span>
                                      </td>
                                    </tr>
                                  </table>
                                </td>
                              </tr>
                            </table>
                            
                            <p style="color: #71717a; font-size: 12px; text-align: center; margin: 30px 0 0;">
                              This is an automated notification from ZeroHassle AI.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </body>
              </html>
            `
          });
          console.log("Admin notification email sent to:", session.widget_configurations.admin_email);
        }
      } catch (emailError) {
        console.error("Failed to send admin notification email:", emailError);
        // Don't fail the join operation if email fails
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        session: {
          id: session.id,
          conversation_id: session.conversation_id,
          status: 'active',
          widget_id: session.widget_id,
          user_email: session.user_email,
          created_at: session.created_at,
        },
        messages: messages || [],
        agentName,
      }),
      {
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("Error joining session:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Failed to join session" }),
      {
        status: 500,
        headers: { ...adminCorsHeaders, "Content-Type": "application/json" },
      }
    );
  }
};

serve(handler);