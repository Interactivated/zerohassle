/**
 * Refresh Gemini Caches - Cron Job
 * 
 * Automatically refreshes Gemini context caches that are about to expire.
 * Runs every 30 minutes to ensure caches stay valid.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { corsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireCronOrAdmin } from "../_shared/internal-auth.ts";

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse (cron job protection)
  const clientIP = getClientIP(req);
  const rateLimitKey = `refresh-gemini-caches:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Scheduled job: only the cron secret (or an administrator) may run it.
    const access = await requireCronOrAdmin(req, supabase);
    if ('response' in access) return access.response;

    console.log('[refresh-gemini-caches] Starting cache refresh check...');

    // Find widgets with Gemini caches that expire within the next 15 minutes
    const now = new Date();
    const fifteenMinutesFromNow = new Date(now.getTime() + 15 * 60 * 1000);

    const { data: expiringWidgets, error } = await supabase
      .from('widget_configurations')
      .select('id, domain, gemini_cache_id, gemini_cache_expires_at, custom_ai_provider, custom_ai_api_key, custom_ai_api_key_name, use_custom_ai')
      .not('gemini_cache_id', 'is', null)
      .not('gemini_cache_expires_at', 'is', null)
      .lte('gemini_cache_expires_at', fifteenMinutesFromNow.toISOString())
      .gte('gemini_cache_expires_at', now.toISOString())
      .eq('enabled', true);

    if (error) {
      console.error('[refresh-gemini-caches] Error fetching widgets:', { error: error.message });
      throw error;
    }

    if (!expiringWidgets || expiringWidgets.length === 0) {
      console.log('[refresh-gemini-caches] No caches expiring soon');
      return new Response(JSON.stringify({
        success: true,
        message: 'No caches need refreshing',
        checked: 0
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`[refresh-gemini-caches] Found ${expiringWidgets.length} caches expiring soon`);

    const results = {
      refreshed: 0,
      failed: 0,
      skipped: 0,
      errors: [] as string[]
    };

    for (const widget of expiringWidgets) {
      try {
        // Determine if it's a custom Gemini key or Lovable AI
        const isCustomGemini = widget.use_custom_ai && widget.custom_ai_provider === 'google';
        
        if (isCustomGemini) {
          // Get the API key
          let apiKey = widget.custom_ai_api_key;
          if (!apiKey && widget.custom_ai_api_key_name) {
            apiKey = Deno.env.get(widget.custom_ai_api_key_name) ?? null;
          }

          if (!apiKey) {
            console.log(`[refresh-gemini-caches] No API key for widget, skipping`);
            results.skipped++;
            continue;
          }

          // Update TTL on existing cache (extend by 1 hour)
          const updateUrl = `${GEMINI_API_BASE}/${widget.gemini_cache_id}?key=${apiKey}`;
          
          const response = await fetch(updateUrl, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ttl: '3600s' // Extend by 1 hour
            }),
          });

          if (!response.ok) {
            const errorText = await response.text();
            console.error(`[refresh-gemini-caches] Failed to extend cache for widget ${widget.id}:`, errorText);
            
            // If cache doesn't exist anymore, clear the reference
            if (response.status === 404) {
              await supabase
                .from('widget_configurations')
                .update({
                  gemini_cache_id: null,
                  gemini_cache_expires_at: null,
                  knowledge_sync_status: 'expired'
                })
                .eq('id', widget.id);
            }
            
            results.failed++;
            results.errors.push(`Widget ${widget.domain || widget.id}: ${response.status}`);
            continue;
          }

          // Update expiration time in database
          const newExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
          await supabase
            .from('widget_configurations')
            .update({
              gemini_cache_expires_at: newExpiresAt
            })
            .eq('id', widget.id);

          console.log(`[refresh-gemini-caches] Extended cache for widget ${widget.domain || widget.id}`);
          results.refreshed++;
        } else {
          // For Lovable AI "caches", just extend the expiration time
          const newExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
          await supabase
            .from('widget_configurations')
            .update({
              gemini_cache_expires_at: newExpiresAt
            })
            .eq('id', widget.id);
          
          console.log(`[refresh-gemini-caches] Extended Lovable AI context for widget ${widget.domain || widget.id}`);
          results.refreshed++;
        }
      } catch (widgetError) {
        console.error(`[refresh-gemini-caches] Error processing widget ${widget.id}:`, widgetError);
        results.failed++;
        results.errors.push(`Widget ${widget.id}: ${widgetError instanceof Error ? widgetError.message : 'Unknown error'}`);
      }
    }

    console.log('[refresh-gemini-caches] Refresh complete:', results);

    return new Response(JSON.stringify({
      success: true,
      ...results,
      total: expiringWidgets.length
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[refresh-gemini-caches] Error:', error);
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Unknown error'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
