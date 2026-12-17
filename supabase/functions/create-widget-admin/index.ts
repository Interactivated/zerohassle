import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { adminCorsHeaders, handleCorsPreflightRequest } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  try {
    const { email, password, widgetId } = await req.json();

    if (!email || !widgetId) {
      throw new Error('Email and widgetId are required');
    }

    // Create admin client with service role key
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    // Verify the requesting user is an admin
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      throw new Error('No authorization header');
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      throw new Error('Unauthorized');
    }

    // Check if user is admin
    const { data: roles } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id);

    const isAdmin = roles?.some(r => r.role === 'admin');
    if (!isAdmin) {
      throw new Error('Only admins can create widget administrators');
    }

    // Check if user with this email already exists
    const { data: existingUsers, error: listError } = await supabaseAdmin.auth.admin.listUsers();
    
    if (listError) {
      console.error('Error listing users:', listError);
      throw listError;
    }

    const existingUser = existingUsers?.users?.find(u => u.email === email);
    
    let targetUserId: string;
    let targetEmail: string;
    let wasExisting = false;

    if (existingUser) {
      // User already exists - just assign the widget to them
      console.log(`User ${email} already exists with ID ${existingUser.id}, assigning widget`);
      targetUserId = existingUser.id;
      targetEmail = existingUser.email || email;
      wasExisting = true;

      // Check if they have a subscription, create one if not
      const { data: existingSub } = await supabaseAdmin
        .from('subscriptions')
        .select('id')
        .eq('user_id', targetUserId)
        .single();

      if (!existingSub) {
        const { error: subError } = await supabaseAdmin
          .from('subscriptions')
          .insert({
            user_id: targetUserId,
            plan_type: 'free',
            widget_limit: 1,
            status: 'active',
          });

        if (subError) {
          console.error('Error creating subscription for existing user:', subError);
        }
      }
    } else {
      // Create new user
      if (!password) {
        throw new Error('Password is required when creating a new user');
      }

      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });

      if (createError) throw createError;

      targetUserId = newUser.user.id;
      targetEmail = newUser.user.email || email;

      // Create subscription for new user
      const { error: subError } = await supabaseAdmin
        .from('subscriptions')
        .insert({
          user_id: targetUserId,
          plan_type: 'free',
          widget_limit: 1,
          status: 'active',
        });

      if (subError) {
        console.error('Error creating subscription:', subError);
      }
    }

    // Assign the widget to this user
    const { error: updateError } = await supabaseAdmin
      .from('widget_configurations')
      .update({ owner_user_id: targetUserId })
      .eq('id', widgetId);

    if (updateError) throw updateError;

    return new Response(
      JSON.stringify({ 
        success: true, 
        userId: targetUserId,
        email: targetEmail,
        wasExistingUser: wasExisting
      }),
      { 
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
        status: 200 
      }
    );

  } catch (error) {
    console.error('Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { 
        headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
        status: 400 
      }
    );
  }
});
