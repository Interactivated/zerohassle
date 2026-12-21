import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { errorMessage } from "../_shared/errors.ts";

interface ResolveSessionRequest {
  sessionId: string;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { sessionId }: ResolveSessionRequest = await req.json();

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

    // Get session and verify ownership
    const { data: session, error: sessionError } = await supabase
      .from("support_sessions")
      .select("*, chat_conversations!inner(id), widget_id")
      .eq("id", sessionId)
      .maybeSingle();

    if (sessionError || !session) {
      return new Response(
        JSON.stringify({ error: 'Session not found' }),
        { status: 404, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if user is authorized to resolve:
    // 1. The assigned agent
    // 2. Widget owner
    // 3. Admin role
    // 4. Support agent for the widget
    const isAssignedAgent = session.admin_user_id === user.id;
    
    // Check if user owns the widget
    const { data: widgetOwner } = await supabase
      .from("widget_configurations")
      .select("owner_user_id")
      .eq("id", session.widget_id)
      .maybeSingle();
    const isWidgetOwner = widgetOwner?.owner_user_id === user.id;
    
    // Check if user is an admin
    const { data: adminRole } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();
    const isAdmin = !!adminRole;
    
    // Check if user is a support agent for the widget
    const { data: agentRecord } = await supabase
      .from("support_agents")
      .select("id")
      .eq("user_id", user.id)
      .eq("widget_id", session.widget_id)
      .maybeSingle();
    const isSupportAgent = !!agentRecord;
    
    console.log("[resolve-support-session] Authorization check:", {
      userId: user.id,
      sessionAdminId: session.admin_user_id,
      isAssignedAgent,
      isWidgetOwner,
      isAdmin,
      isSupportAgent
    });
    
    if (!isAssignedAgent && !isWidgetOwner && !isAdmin && !isSupportAgent) {
      return new Response(
        JSON.stringify({ error: 'Not authorized to resolve this session' }),
        { status: 403, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Update session to resolved
    const { error: updateError } = await supabase
      .from("support_sessions")
      .update({
        status: 'resolved',
        resolved_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq("id", sessionId);

    if (updateError) {
      console.error("Error updating session:", updateError);
      throw new Error("Failed to resolve session");
    }

    // Send a system message to the conversation
    await supabase
      .from("chat_messages")
      .insert({
        conversation_id: session.conversation_id,
        role: 'assistant',
        content: '✅ This conversation has been resolved. Thank you for contacting support!',
        is_human_agent: false
      });

    console.log("Session resolved:", sessionId);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...adminCorsHeaders,
      },
    });
  } catch (error) {
    console.error("Error in resolve-support-session function:", error);
    return new Response(
      JSON.stringify({ error: errorMessage(error) }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", ...adminCorsHeaders },
      }
    );
  }
};

serve(handler);
