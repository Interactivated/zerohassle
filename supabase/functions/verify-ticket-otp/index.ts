import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { 
  widgetCorsHeaders, 
  handleCorsPreflightRequest,
  enforceRateLimit,
  RATE_LIMIT_PRESETS,
  getClientIP,
  corsResponse,
  corsErrorResponse
} from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  // Rate limiting: SECURITY preset (3 requests per 5 minutes) to prevent brute force
  // Very strict because OTP verification is security-sensitive
  const clientIP = getClientIP(req);
  const rateLimitResponse = enforceRateLimit(
    req, 
    RATE_LIMIT_PRESETS.SECURITY, 
    widgetCorsHeaders,
    `otp-verify:${clientIP}`
  );
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const { email, otp, widgetId } = await req.json();

    console.log('Verify OTP request (redacted)');

    if (!email || !otp || !widgetId) {
      return new Response(
        JSON.stringify({ error: 'Email, OTP, and widgetId are required' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Find valid OTP
    const { data: otpRecord, error: otpError } = await supabase
      .from('ticket_access_otps')
      .select('*')
      .eq('email', email.toLowerCase())
      .eq('widget_id', widgetId)
      .eq('otp_code', otp)
      .eq('verified', false)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    if (otpError || !otpRecord) {
      console.log('Invalid or expired OTP:', otpError?.message);
      return new Response(
        JSON.stringify({ error: 'Invalid or expired OTP' }),
        { status: 400, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Mark OTP as used
    await supabase
      .from('ticket_access_otps')
      .update({ verified: true, used_at: new Date().toISOString() })
      .eq('id', otpRecord.id);

    // Fetch all tickets for this email
    const { data: tickets, error: ticketsError } = await supabase
      .from('support_tickets')
      .select('*')
      .eq('widget_id', widgetId)
      .eq('visitor_email', email.toLowerCase())
      .order('created_at', { ascending: false });

    if (ticketsError) {
      console.error('Error fetching tickets:', ticketsError);
      return new Response(
        JSON.stringify({ error: 'Failed to fetch tickets' }),
        { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('OTP verified, returning', tickets?.length || 0, 'tickets');

    return new Response(
      JSON.stringify({ success: true, tickets: tickets || [] }),
      { status: 200, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in verify-ticket-otp:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...widgetCorsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
