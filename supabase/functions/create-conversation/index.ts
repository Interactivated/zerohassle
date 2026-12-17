import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { validateVisitorSession } from "../_shared/visitor-session.ts";
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

const corsHeaders = widgetCorsHeaders;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `create-conversation:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const { sourceDomain, widgetId: providedWidgetId } = await req.json();

    if (typeof sourceDomain !== 'string' || sourceDomain.length > 255) {
      throw new Error('Invalid sourceDomain');
    }

    // SECURITY FIX: Validate visitor session cryptographically from headers
    // instead of trusting the body-provided visitorSessionId
    const validatedSessionId = await validateVisitorSession(req);
    
    if (!validatedSessionId) {
      console.log('[create-conversation] Invalid or missing session token');
      return new Response(
        JSON.stringify({ error: "Unauthorized - valid session token required" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log('[create-conversation] Session validated');

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceKey) {
      throw new Error('Backend not configured');
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    // Resolve widget_id: prefer explicit widgetId, then domain lookup
    let widgetId = null;
    
    // 1. If widgetId was explicitly provided, validate it exists
    if (providedWidgetId && typeof providedWidgetId === 'string') {
      const { data: widgetData } = await supabase
        .from('widget_configurations')
        .select('id')
        .eq('id', providedWidgetId)
        .eq('enabled', true)
        .maybeSingle();
      
      if (widgetData) {
        widgetId = widgetData.id;
        console.log('[create-conversation] Using provided widget_id');
      }
    }
    
    // 2. Fallback: domain-based lookup
    if (!widgetId && sourceDomain) {
      const normalizedDomain = sourceDomain
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/:\d+$/, '') // strip port
        .split('/')[0];
      
      // Build candidate domains including Lovable preview variants
      const domainCandidates = [normalizedDomain, `www.${normalizedDomain}`, sourceDomain];
      const projectIdMatch = normalizedDomain.match(/^([a-f0-9-]+)\.lovableproject\.com$/);
      if (projectIdMatch) {
        domainCandidates.push(`id-preview--${projectIdMatch[1]}.lovable.app`);
      }
      
      console.log('[create-conversation] Looking up widget for domain');
      
      const { data: widgetData } = await supabase
        .from('widget_configurations')
        .select('id')
        .in('domain', domainCandidates)
        .maybeSingle();
      
      if (widgetData) {
        widgetId = widgetData.id;
        console.log('[create-conversation] Found widget via domain');
      } else {
        // Fallback: alias table (one widget can serve many domains)
        const { data: alias } = await supabase
          .from('widget_domain_aliases')
          .select('widget_id')
          .in('domain', domainCandidates)
          .maybeSingle();

        if (alias?.widget_id) {
          widgetId = alias.widget_id;
          console.log('[create-conversation] Found widget via domain alias');
        } else {
          console.log('[create-conversation] No widget found for domain');
        }
      }
    }

    // Insert anonymous conversation with widget_id and validated visitor_session_id
    const { data, error } = await supabase
      .from('chat_conversations')
      .insert({ 
        source_domain: sourceDomain,
        widget_id: widgetId,
        visitor_session_id: validatedSessionId
      })
      .select('id')
      .single();

    if (error) {
      console.error('[create-conversation] Insert error:', { error: error.message });
      throw error;
    }

    console.log('[create-conversation] Created conversation:', sanitizePlainText(data.id), 'with widget_id:', widgetId ? sanitizePlainText(widgetId) : 'none');

    return new Response(JSON.stringify({ id: data.id }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('create-conversation error:', e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : 'Unknown error' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
