import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { validateVisitorSession } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

interface SignedUrlRequest {
  storagePath: string;
  conversationId?: string;
  ticketId?: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { storagePath, conversationId, ticketId }: SignedUrlRequest = await req.json();

    if (!storagePath) {
      return new Response(
        JSON.stringify({ error: 'Missing storagePath' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[get-signed-attachment-url] Request for: ${storagePath}`);

    // Check for authenticated user first
    const authHeader = req.headers.get('Authorization');
    let userId: string | null = null;
    
    if (authHeader?.startsWith('Bearer ')) {
      const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } }
      });
      
      const { data: { user }, error: userError } = await supabaseAuth.auth.getUser();
      
      if (!userError && user) {
        userId = user.id;
      }
    }

    // Check for visitor session if no authenticated user
    let visitorSessionId: string | null = null;
    if (!userId) {
      visitorSessionId = await validateVisitorSession(req);
    }

    // Must have either authenticated user or valid visitor session
    if (!userId && !visitorSessionId) {
      console.log('[get-signed-attachment-url] No valid auth or visitor session');
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate access based on user type
    let hasAccess = false;

    if (userId) {
      // Check if authenticated user has access
      // Admin users have full access
      const { data: isAdmin } = await supabaseAdmin.rpc('is_admin', { _user_id: userId });
      if (isAdmin) {
        hasAccess = true;
      } else if (conversationId) {
        // Check conversation access for authenticated users
        const { data: conv } = await supabaseAdmin
          .from('chat_conversations')
          .select('id, widget_id, user_id')
          .eq('id', conversationId)
          .single();

        if (conv) {
          if (conv.user_id === userId) {
            hasAccess = true;
          } else {
            // Check widget ownership/agent access
            const { data: ownsWidget } = await supabaseAdmin.rpc('user_owns_widget', { 
              _user_id: userId, 
              _widget_id: conv.widget_id 
            });
            const { data: isAgent } = await supabaseAdmin.rpc('user_is_agent_for_widget', { 
              _user_id: userId, 
              _widget_id: conv.widget_id 
            });
            const { data: isAssigned } = await supabaseAdmin.rpc('user_is_assigned_to_widget', { 
              _user_id: userId, 
              _widget_id: conv.widget_id 
            });
            
            hasAccess = ownsWidget || isAgent || isAssigned;
          }
        }
      } else if (ticketId) {
        // Check ticket access for authenticated users
        const { data: ticket } = await supabaseAdmin
          .from('support_tickets')
          .select('id, widget_id, assigned_agent_id')
          .eq('id', ticketId)
          .single();

        if (ticket) {
          if (ticket.assigned_agent_id === userId) {
            hasAccess = true;
          } else {
            const { data: ownsWidget } = await supabaseAdmin.rpc('user_owns_widget', { 
              _user_id: userId, 
              _widget_id: ticket.widget_id 
            });
            const { data: isAgent } = await supabaseAdmin.rpc('user_is_agent_for_widget', { 
              _user_id: userId, 
              _widget_id: ticket.widget_id 
            });
            const { data: isAssigned } = await supabaseAdmin.rpc('user_is_assigned_to_widget', { 
              _user_id: userId, 
              _widget_id: ticket.widget_id 
            });
            
            hasAccess = ownsWidget || isAgent || isAssigned;
          }
        }
      }
    } else if (visitorSessionId) {
      // Validate visitor session access to conversation/ticket
      if (conversationId) {
        const { data: conv } = await supabaseAdmin
          .from('chat_conversations')
          .select('visitor_session_id')
          .eq('id', conversationId)
          .single();

        hasAccess = conv?.visitor_session_id === visitorSessionId;
      } else if (ticketId) {
        const { data: ticket } = await supabaseAdmin
          .from('support_tickets')
          .select('visitor_session_id')
          .eq('id', ticketId)
          .single();

        hasAccess = ticket?.visitor_session_id === visitorSessionId;
      }
    }

    if (!hasAccess) {
      console.log('[get-signed-attachment-url] Access denied');
      return new Response(
        JSON.stringify({ error: 'Access denied to this attachment' }),
        { status: 403, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Generate signed URL (1 hour expiry)
    const { data: signedUrlData, error: signedUrlError } = await supabaseAdmin.storage
      .from('chat-attachments')
      .createSignedUrl(storagePath, 3600);

    if (signedUrlError) {
      console.error('[get-signed-attachment-url] Error generating signed URL:', signedUrlError);
      return new Response(
        JSON.stringify({ error: 'Failed to generate signed URL' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[get-signed-attachment-url] Signed URL generated successfully');

    return new Response(
      JSON.stringify({ signedUrl: signedUrlData.signedUrl }),
      { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[get-signed-attachment-url] Error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
