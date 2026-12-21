// Visitor-facing email branding per tenant. White-label tenants never show
// ZeroHassle logo, name, footer or links; ZeroHassle's own widgets keep today's look.
import { emailSenderFor, isWhiteLabel, brandNameOf, type BrandConfig } from "./tenantBranding.ts";
import { table, type DbClient } from "./types.ts";

export interface EmailBrand {
  whiteLabel: boolean;
  brand: string;
  from: (defaultFrom: string) => string;
  replyTo?: string;
  logoHtml: (legacyImgHtml: string) => string;
  footerText: string;
  leadRecipient: string | null;
}

export async function loadEmailBrand(supabase: DbClient, widgetId?: string | null): Promise<EmailBrand> {
  let cfg: BrandConfig | null = null;
  if (widgetId) {
    try {
      const { data } = await table(supabase, 'widget_configurations')
        .select('white_label, brand_name, ai_name, domain, email_from_name, email_from_address, email_reply_to, lead_recipient_email')
        .eq('id', widgetId).maybeSingle();
      cfg = (data as BrandConfig | null) ?? null;
    } catch (_) { cfg = null; }
  }
  const wl = isWhiteLabel(cfg);
  const brand = brandNameOf(cfg);
  const year = new Date().getFullYear();
  return {
    whiteLabel: wl,
    brand,
    from: (defaultFrom: string) => emailSenderFor(cfg, defaultFrom).from,
    replyTo: cfg ? emailSenderFor(cfg, 'x <x@x>').replyTo : undefined,
    logoHtml: (legacy: string) => (wl ? '' : legacy),
    footerText: wl ? `© ${year} ${brand}` : `© ${year} ZeroHassle AI. All rights reserved.`,
    leadRecipient: cfg?.lead_recipient_email || null,
  };
}
