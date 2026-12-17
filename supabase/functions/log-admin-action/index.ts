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
      throw new Error('Only admins can log actions');
    }

    const { action_type, action_description, target_table, target_id, metadata } = await req.json();

    if (!action_type || !action_description) {
      throw new Error('Action type and description are required');
    }

    // Log the action
    const { data, error } = await supabase
      .from('admin_audit_log')
      .insert({
        admin_user_id: adminUser.id,
        action_type,
        action_description,
        target_table: target_table || null,
        target_id: target_id || null,
        metadata: metadata || {},
        ip_address: req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || null,
        user_agent: req.headers.get('user-agent') || null,
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    return new Response(
      JSON.stringify({ success: true, log: data }),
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
