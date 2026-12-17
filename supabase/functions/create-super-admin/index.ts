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
      throw new Error('Only admins can create super admins');
    }

    const { email, password } = await req.json();

    if (!email || !password) {
      throw new Error('Email and password are required');
    }

    // Create user with admin privileges
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

    if (createError) {
      throw createError;
    }

    // Create subscription for new user
    const { error: subError } = await supabase
      .from('subscriptions')
      .insert({
        user_id: newUser.user.id,
        plan_type: 'plus',
        widget_limit: 9999,
        status: 'active',
      });

    if (subError) {
      console.error('Error creating subscription:', subError);
    }

    // Assign admin role to the new user
    const { error: roleError } = await supabase
      .from('user_roles')
      .insert({
        user_id: newUser.user.id,
        role: 'admin',
      });

    if (roleError) {
      console.error('Error assigning admin role:', roleError);
      throw roleError;
    }

    // Log the action in audit trail
    const { error: auditError } = await supabase
      .from('admin_audit_log')
      .insert({
        admin_user_id: adminUser.id,
        action_type: 'CREATE_SUPER_ADMIN',
        action_description: `Created new super admin: ${email}`,
        target_table: 'user_roles',
        target_id: newUser.user.id,
        metadata: { email, created_user_id: newUser.user.id },
      });

    if (auditError) {
      console.error('Error logging audit:', auditError);
    }

    return new Response(
      JSON.stringify({ 
        success: true, 
        user_id: newUser.user.id,
        email: newUser.user.email 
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
