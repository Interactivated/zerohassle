import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.0";
import { adminCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP, corsResponse, corsErrorResponse } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { requireAdminAuth } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest(adminCorsHeaders);
  }

  // Rate limiting per IP to prevent abuse (API key validation is sensitive)
  const clientIP = getClientIP(req);
  const rateLimitKey = `validate-ai-api-key:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STRICT, adminCorsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Require admin authentication for API key validation
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabaseClient = createClient(supabaseUrl, supabaseServiceKey);

  const authResult = await requireAdminAuth(req, {
    supabaseClient,
    corsHeaders: adminCorsHeaders,
    logger: (message, context) => {
      console.warn('[validate-ai-api-key] Auth warning:', message, context);
    },
  });

  if ('response' in authResult) {
    return authResult.response;
  }

  const adminUser = authResult.user;

  try {
    const { provider, apiKey, model } = await req.json();

    if (!provider || !apiKey) {
      return new Response(
        JSON.stringify({ valid: false, error: 'Provider and API key are required' }),
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    let endpoint = '';
    let headers: Record<string, string> = {};
    let body: string = '';
    const method = 'POST';

    // Configure request based on provider
    switch (provider) {
      case 'openai':
        endpoint = 'https://api.openai.com/v1/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      case 'anthropic':
        endpoint = 'https://api.anthropic.com/v1/messages';
        headers = {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'claude-3-haiku-20240307',
          max_tokens: 5,
          messages: [{ role: 'user', content: 'Hi' }],
        });
        break;

      case 'google': {
        const googleModel = model || 'gemini-1.5-flash';
        endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${googleModel}:generateContent?key=${apiKey}`;
        headers = {
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          contents: [{ parts: [{ text: 'Hi' }] }],
          generationConfig: { maxOutputTokens: 5 },
        });
        break;
      }

      case 'azure':
        // Azure requires endpoint URL, we'll just validate the key format
        if (!apiKey || apiKey.length < 32) {
          return new Response(
            JSON.stringify({ valid: false, error: 'Azure API key appears to be invalid format' }),
            { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ valid: true, message: 'Azure API key format validated. Connection will be tested on first use.' }),
          { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );

      case 'openrouter':
        endpoint = 'https://openrouter.ai/api/v1/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://zerohassle.ai',
        };
        body = JSON.stringify({
          model: model || 'openai/gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      case 'groq':
        endpoint = 'https://api.groq.com/openai/v1/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'llama-3.1-8b-instant',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      case 'together':
        endpoint = 'https://api.together.xyz/v1/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'meta-llama/Llama-3-8b-chat-hf',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      case 'mistral':
        endpoint = 'https://api.mistral.ai/v1/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'mistral-small-latest',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      case 'perplexity':
        endpoint = 'https://api.perplexity.ai/chat/completions';
        headers = {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        body = JSON.stringify({
          model: model || 'llama-3.1-sonar-small-128k-online',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5,
        });
        break;

      default:
        return new Response(
          JSON.stringify({ valid: false, error: `Unknown provider: ${provider}` }),
          { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
    }

    console.log(`Validating ${provider} API key with model: ${model || 'default'}`);

    const response = await fetch(endpoint, {
      method,
      headers,
      body,
    });

    const responseText = await response.text();
    let responseData;
    try {
      responseData = JSON.parse(responseText);
    } catch {
      responseData = { raw: responseText };
    }

    console.log(`${provider} validation response status: ${response.status}`);

    if (response.ok) {
      return new Response(
        JSON.stringify({ 
          valid: true, 
          message: `Successfully connected to ${provider}. API key is valid.`,
          provider,
          model: model || 'default'
        }),
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    } else {
      // Parse common error messages
      let errorMessage = 'API key validation failed';
      
      if (response.status === 401 || response.status === 403) {
        errorMessage = 'Invalid API key or unauthorized access';
      } else if (response.status === 429) {
        errorMessage = 'Rate limit exceeded - but API key appears valid';
        return new Response(
          JSON.stringify({ valid: true, message: errorMessage, warning: true }),
          { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
        );
      } else if (responseData?.error?.message) {
        errorMessage = responseData.error.message;
      } else if (responseData?.message) {
        errorMessage = responseData.message;
      }

      return new Response(
        JSON.stringify({ valid: false, error: errorMessage }),
        { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' } }
      );
    }
  } catch (error: unknown) {
    console.error('API key validation error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Validation request failed';
    return new Response(
      JSON.stringify({ valid: false, error: errorMessage }),
      { headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
