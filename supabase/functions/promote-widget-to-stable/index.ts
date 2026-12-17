import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { requireAdminAuth } from "../_shared/auth.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

Deno.serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (admin function)
  const clientIP = getClientIP(req);
  const rateLimitKey = `promote-widget-to-stable:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    // Create Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') || '' } }
    });

    // Verify admin access using centralized auth
    const authResult = await requireAdminAuth(req, {
      supabaseClient: supabase,
      corsHeaders: adminCorsHeaders,
      logger: (message, context) => {
        console.warn('[promote-widget-to-stable] Auth warning:', message, context);
      },
    });

    if ('response' in authResult) {
      return authResult.response;
    }

    const adminUser = authResult.user;

    // Get GitHub configuration from secrets
    const githubPat = Deno.env.get('GITHUB_PAT');
    const repoOwner = Deno.env.get('GITHUB_REPO_OWNER');
    const repoName = Deno.env.get('GITHUB_REPO_NAME');

    if (!githubPat || !repoOwner || !repoName) {
      console.error('[promote-widget-to-stable] Missing GitHub configuration');
      return new Response(
        JSON.stringify({ error: 'GitHub integration not configured. Missing GITHUB_PAT, GITHUB_REPO_OWNER, or GITHUB_REPO_NAME secrets.' }),
        { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[promote-widget-to-stable] Triggering workflow for ${repoOwner}/${repoName}`);

    // Trigger the GitHub Actions workflow
    const workflowUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/actions/workflows/promote-widget.yml/dispatches`;
    
    const response = await fetch(workflowUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${githubPat}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        ref: 'main',
        inputs: {
          confirm: 'promote'
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[promote-widget-to-stable] GitHub API error:', response.status, errorText);
      
      if (response.status === 404) {
        return new Response(
          JSON.stringify({ error: 'Workflow not found. Ensure promote-widget.yml exists in the repository.' }),
          { status: 404, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      if (response.status === 401 || response.status === 403) {
        return new Response(
          JSON.stringify({ error: 'GitHub authentication failed. Check your GITHUB_PAT token permissions.' }),
          { status: 403, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ error: `GitHub API error: ${response.status} - ${errorText}` }),
        { status: response.status, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Log the admin action
    try {
      await supabase.from('admin_audit_log').insert({
        action: 'promote_widget_to_stable',
        user_id: adminUser.id,
        target_type: 'widget',
        target_id: null,
        old_value: null,
        new_value: JSON.stringify({ 
          triggered_at: new Date().toISOString(),
          repository: `${repoOwner}/${repoName}`
        })
      });
    } catch (logError) {
      console.warn('[promote-widget-to-stable] Failed to log admin action:', logError);
    }

    console.log('[promote-widget-to-stable] Workflow triggered successfully');

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Widget promotion workflow triggered successfully. The canary version will be promoted to stable in about 30-60 seconds.' 
      }),
      { status: 200, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('[promote-widget-to-stable] Unexpected error:', error);
    const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
