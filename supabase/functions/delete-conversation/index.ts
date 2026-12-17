import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateConversationAccess } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

const corsHeaders = widgetCorsHeaders;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `delete-conversation:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { conversationId } = await req.json();

    if (!conversationId) {
      return new Response(
        JSON.stringify({ error: "conversationId is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // SECURITY FIX: Validate conversation access using cryptographic session validation
    // instead of trusting body-provided visitorSessionId
    const validation = await validateConversationAccess(req, conversationId, supabase);
    
    if (!validation.valid) {
      console.error("[delete-conversation] Access denied:", { error: validation.error });
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log("[delete-conversation] Access validated");

    // Delete related records first (cascade manually)
    // 1. Delete chat attachments linked to messages
    const { data: messages } = await supabase
      .from("chat_messages")
      .select("id")
      .eq("conversation_id", conversationId);

    if (messages && messages.length > 0) {
      const messageIds = messages.map((m) => m.id);
      await supabase
        .from("chat_attachments")
        .delete()
        .in("message_id", messageIds);
    }

    // 2. Delete chat messages
    await supabase
      .from("chat_messages")
      .delete()
      .eq("conversation_id", conversationId);

    // 3. Delete support sessions
    await supabase
      .from("support_sessions")
      .delete()
      .eq("conversation_id", conversationId);

    // 4. Finally delete the conversation
    const { error: deleteError } = await supabase
      .from("chat_conversations")
      .delete()
      .eq("id", conversationId);

    if (deleteError) {
      console.error("[delete-conversation] Delete error:", { error: deleteError.message });
      return new Response(
        JSON.stringify({ error: "Failed to delete conversation" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log("[delete-conversation] Successfully deleted conversation:", conversationId);

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("[delete-conversation] Error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
