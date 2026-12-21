import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.74.0';
import { widgetCorsHeaders, handleCorsPreflightRequest, enforceRateLimit, RATE_LIMIT_PRESETS, getClientIP } from "../_shared/cors.ts";
import { sanitizePlainText } from "../_shared/validation.ts";
import { computeSupportStatus } from "../_shared/supportSchedule.ts";
import { widgetBrandingFields } from "../_shared/tenantBranding.ts";
import { localizedGreeting, localizedWelcome, localizeTiles, tilesAreSystemDefault, localizedUiStrings } from "../_shared/widgetDefaults.ts";

const corsHeaders = widgetCorsHeaders;

interface QuickHelpTileConfig {
  id: string;
  label: string;
  prompt: string;
  enabled: boolean;
  order: number;
}

interface WidgetConfig {
  primaryColor: string;
  position: string;
  positionDesktop?: string;
  positionMobile?: string;
  greeting?: string;
  autoOpen: boolean;
  openDelay: number;
  enabled: boolean;
  widgetTitle?: string;
  welcomeMessage?: string;
  supportOnline?: boolean;
  supportHours?: string;
  quickHelpTiles?: QuickHelpTileConfig[];
  widgetVariant?: string;
  widgetFont?: string | null;
  ticketsEnabled?: boolean;
  multiChatEnabled?: boolean;
  launcherEmoji?: string;
  ownerPlanFeatures?: {
    can_contact_human: boolean;
    has_advanced_support: boolean;
    plan_type: string;
  };
}

// Hostname (optionally with a port): letters, digits, dots, hyphens and underscores only.
const SAFE_DOMAIN_RE = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?(:\d{1,5})?$/i;

Deno.serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return handleCorsPreflightRequest();
  }

  // Rate limiting per IP to prevent abuse
  const clientIP = getClientIP(req);
  const rateLimitKey = `get-widget-config:${clientIP}`;
  const rateLimitResponse = enforceRateLimit(req, RATE_LIMIT_PRESETS.STANDARD, corsHeaders, rateLimitKey);
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get domain and client IP from request
    const { domain } = await req.json();

    if (!domain) {
      return new Response(
        JSON.stringify({ error: 'Domain is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Normalize domain (strip protocol, www, path, lowercase)
    const rawDomain = typeof domain === 'string' ? domain.trim() : '';
    const normalized = rawDomain
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0];

    // The domain is used in database filters below. Only plain hostnames
    // (optionally with a port) are accepted, so a crafted value can never add
    // extra filter clauses or array elements.
    if (!SAFE_DOMAIN_RE.test(normalized) || rawDomain.length > 255 || !/^[a-z0-9.:/_-]+$/i.test(rawDomain)) {
      return new Response(
        JSON.stringify({ error: 'Invalid domain' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[get-widget-config] Fetching widget config for domain');

    // Check IP/domain whitelist (support www variants)
    const whitelistCandidates = Array.from(new Set([
      rawDomain,
      normalized,
      `www.${normalized}`,
      clientIP !== 'unknown' ? clientIP : null,
    ].filter(Boolean) as string[]));

    // Values are passed as a parameter list (no hand-built filter string).
    const { data: whitelistCheck, error: whitelistError } = await supabase
      .from('ip_whitelist')
      .select('*')
      .eq('enabled', true)
      .in('ip_address', whitelistCandidates)
      .limit(1)
      .maybeSingle();

    if (whitelistError) {
      console.error('[get-widget-config] Error checking whitelist:', { error: whitelistError.message });
    }

    if (!whitelistCheck) {
      console.log('[get-widget-config] IP/Domain not whitelisted');
      return new Response(
        JSON.stringify({ error: 'Access denied. Please contact support to enable widget access.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('IP/Domain whitelisted:', whitelistCheck.ip_address);

    // Try to fetch domain-specific configuration (match common variants)
    const { data: domainConfig, error: domainError } = await supabase
      .from('widget_configurations')
      .select('*')
      .in('domain', [normalized, `www.${normalized}`, rawDomain])
      .eq('enabled', true)
      .maybeSingle();

    if (domainError) {
      console.error('Error fetching domain config:', domainError);
    }

    // If no exact-domain match, try the alias table (one widget can serve many domains)
    let config = domainConfig;
    if (!config) {
      const { data: alias, error: aliasError } = await supabase
        .from('widget_domain_aliases')
        .select('widget_id')
        .in('domain', [normalized, `www.${normalized}`, rawDomain])
        .maybeSingle();

      if (aliasError) {
        console.error('Error fetching alias config:', aliasError);
      }

      if (alias?.widget_id) {
        const { data: aliased, error: aliasedError } = await supabase
          .from('widget_configurations')
          .select('*')
          .eq('id', alias.widget_id)
          .eq('enabled', true)
          .maybeSingle();

        if (aliasedError) {
          console.error('Error fetching aliased widget:', aliasedError);
        }
        if (aliased) {
          console.log('[get-widget-config] Resolved via domain alias');
          config = aliased;
        }
      }
    }

    // If still no config, try matching against staging_domains arrays (canary deployments)
    if (!config) {
      const { data: stagingMatch, error: stagingError } = await supabase
        .from('widget_configurations')
        .select('*')
        .eq('enabled', true)
        .overlaps('staging_domains', [normalized, `www.${normalized}`])
        .maybeSingle();

      if (stagingError) {
        console.error('Error fetching staging config:', stagingError);
      }
      if (stagingMatch) {
        console.log('[get-widget-config] Resolved via staging_domains');
        config = stagingMatch;
      }
    }

    // If still no config, fall back to the global default row
    if (!config) {
      console.log('No domain-specific config found, fetching default');
      const { data: defaultConfig, error: defaultError } = await supabase
        .from('widget_configurations')
        .select('*')
        .eq('domain', 'default')
        .eq('enabled', true)
        .maybeSingle();

      if (defaultError) {
        console.error('Error fetching default config:', defaultError);
      }

      config = defaultConfig;
    }

    // If still no config, return hardcoded defaults
    if (!config) {
      console.log('No config found, returning defaults');
      const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
      return new Response(
        JSON.stringify({
          supabaseUrl,
          supabaseKey: supabaseAnonKey,
          primaryColor: '#F58220',
          position: 'bottom-right',
          greeting: localizedGreeting('en'),
          autoOpen: false,
          openDelay: 0,
          enabled: true,
          defaultLanguage: 'en',
          uiStrings: localizedUiStrings('en'),
          ownerPlanFeatures: {
            can_contact_human: false,
            has_advanced_support: false,
            plan_type: 'free'
          }
        } as WidgetConfig & { supabaseUrl: string; supabaseKey: string; defaultLanguage: string; uiStrings: ReturnType<typeof localizedUiStrings> }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch owner's plan features
    let ownerPlanFeatures = {
      can_contact_human: false,
      has_advanced_support: false,
      plan_type: 'free'
    };

    if (config.owner_user_id) {
      const { data: planData, error: planError } = await supabase.rpc('get_plan_features', {
        user_uuid: config.owner_user_id
      });

      if (planError) {
        console.error('Error fetching owner plan features:', planError);
      } else if (planData && planData.length > 0) {
        ownerPlanFeatures = {
          can_contact_human: planData[0].can_contact_human || false,
          has_advanced_support: planData[0].has_advanced_support || false,
          plan_type: planData[0].plan_type || 'free'
        };
        console.log('Owner plan features:', ownerPlanFeatures);
      }
    }

    // Return configuration with Supabase credentials (use anon key for client)
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    
    // Determine widget version:
    // 1. If requesting domain is in staging_domains (non-empty) → canary
    // 2. Otherwise → stable (live)
    // If staging_domains is empty, live version is always loaded by default.
    const stagingDomains: string[] = Array.isArray(config.staging_domains) ? config.staging_domains : [];
    const stagingNormalized = stagingDomains
      .map((d: string) => (d || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0])
      .filter(Boolean);

    let widgetVersion = 'stable';
    if (stagingNormalized.length > 0 && (stagingNormalized.includes(normalized) || stagingNormalized.includes(`www.${normalized}`))) {
      widgetVersion = 'canary';
    }
    const versionFolder = widgetVersion === 'canary' ? 'canary' : 'live';
    const cssUrl = `https://zerohassle.ai/${versionFolder}/zerohassle-chat-widget.css`;

    // Apply draft overrides for canary visitors only. Production domains
    // always see the last-published config — never an in-progress draft.
    if (widgetVersion === 'canary' && config.draft_config && typeof config.draft_config === 'object') {
      const draft = config.draft_config as Record<string, unknown>;
      for (const key of Object.keys(draft)) {
        if (draft[key] !== undefined) {
          (config as Record<string, unknown>)[key] = draft[key];
        }
      }
      console.log('[get-widget-config] Applied draft overrides for canary domain');
    }

    // SECURITY: This endpoint is called by external widget embeds - do NOT expose sensitive fields
    // Fields like admin_email, custom_ai_api_key_name, and training_data_content should never be sent to widgets

    // Resolve language baseline + localize owner-untouched defaults
    const defaultLanguage: string = (config.default_language || 'en').toLowerCase();
    const greeting = config.greeting && config.greeting.trim()
      ? config.greeting
      : localizedGreeting(defaultLanguage);
    const welcomeMessage = config.welcome_message && config.welcome_message.trim()
      ? config.welcome_message
      : (defaultLanguage !== 'en' ? localizedWelcome(defaultLanguage) : undefined);
    const rawTiles = config.quick_help_tiles || undefined;
    const quickHelpTiles = (rawTiles && tilesAreSystemDefault(rawTiles))
      ? localizeTiles(rawTiles, defaultLanguage)
      : rawTiles;

const supportStatus = computeSupportStatus(config, new Date());

const response: WidgetConfig & Record<string, unknown> & {
      supabaseUrl: string;
      supabaseKey: string;
      widgetId: string;
      ownerPlanFeatures: typeof ownerPlanFeatures;
      widgetVersion: string;
      cssUrl: string;
      defaultLanguage: string;
      uiStrings: ReturnType<typeof localizedUiStrings>;
    } = {
      supabaseUrl,
      supabaseKey: supabaseAnonKey,
      widgetId: config.id,
      primaryColor: config.primary_color,
      position: config.position,
      positionDesktop: config.position_desktop || config.position || 'bottom-right',
      positionMobile: config.position_mobile || config.position || 'bottom-right',
      greeting,
      autoOpen: config.auto_open,
      openDelay: config.open_delay,
      enabled: config.enabled,
      widgetTitle: config.widget_title || undefined,
      welcomeMessage,
      // supportOnline now means "a live agent can take over right now" (schedule + handoff aware).
      supportOnline: supportStatus.agentsOnline,
      supportHours: supportStatus.hoursText(defaultLanguage) || undefined,
      hoursText: supportStatus.hoursText(defaultLanguage),
      supportSchedule: config.support_schedule || null,
      supportTimezone: config.support_timezone || null,
      isOpenNow: supportStatus.isOpenNow,
      agentsOnline: supportStatus.agentsOnline,
      humanHandoffEnabled: config.human_handoff_enabled !== false,
      ...widgetBrandingFields(config),
      quickHelpTiles,
      widgetVariant: config.widget_variant || 'bubble',
      widgetFont: config.widget_font || null,
      ticketsEnabled: config.tickets_enabled !== false,
      multiChatEnabled: config.multi_chat_enabled !== false,
      launcherEmoji: config.launcher_emoji || undefined,
      ownerPlanFeatures,
      defaultLanguage,
      uiStrings: localizedUiStrings(defaultLanguage),
      widgetVersion,
      cssUrl,
      // NOTE: The following fields are intentionally NOT exposed for security:
      // - admin_email (PII)
      // - custom_ai_api_key_name (sensitive config)
      // - training_data_content (proprietary data)
    };

    console.log('Returning config with owner plan features:', response);

    return new Response(
      JSON.stringify(response),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error in get-widget-config:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
