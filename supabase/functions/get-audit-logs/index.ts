import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader) {
      throw new Error('No authorization header');
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify admin status
    const token = authHeader.replace('Bearer ', '');
    const { data: { user: adminUser }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !adminUser) {
      throw new Error('Invalid authentication');
    }

    const { data: roles } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', adminUser.id)
      .eq('role', 'admin');

    if (!roles || roles.length === 0) {
      throw new Error('Only admins can view audit logs');
    }

    const url = new URL(req.url);
    const limit = parseInt(url.searchParams.get('limit') || '50');
    const offset = parseInt(url.searchParams.get('offset') || '0');
    const action_type = url.searchParams.get('action_type');

    // Fetch audit logs
    let query = supabase
      .from('admin_audit_log')
      .select('*')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (action_type) {
      query = query.eq('action_type', action_type);
    }

    const { data: logs, error } = await query;

    if (error) {
      throw error;
    }

    // Get admin emails for each log entry
    const adminIds = [...new Set(logs?.map(log => log.admin_user_id) || [])];
    const { data: emailData } = await supabase.functions.invoke('get-user-emails-batch', {
      body: { userIds: adminIds }
    });

    const emailMap = emailData?.emails || {};

    const logsWithEmails = logs?.map(log => ({
      ...log,
      admin_email: emailMap[log.admin_user_id] || 'Unknown',
    })) || [];

    // Get total count for pagination
    const { count } = await supabase
      .from('admin_audit_log')
      .select('*', { count: 'exact', head: true });

    return new Response(
      JSON.stringify({ 
        success: true, 
        logs: logsWithEmails,
        total: count || 0,
        limit,
        offset
      }),
      { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { 
        status: 400,
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
