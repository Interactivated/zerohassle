// Centralized pricing configuration
// Single source of truth for all plan pricing, Stripe IDs, and features

export type PlanType = 'free' | 'trial' | 'pro' | 'plus' | 'enterprise';
export type BillingInterval = 'monthly' | 'annual';

export interface PlanPricing {
  monthly: number;
  annual: number; // per month when billed annually
  annualTotal: number; // total annual cost
  savings: number; // percentage savings for annual
  currency: string;
}

export interface PlanFeatures {
  widgetLimit: number | 'unlimited';
  websiteCrawlPages: number | 'unlimited';
  features: string[];
  description: string;
  shortDescription: string;
}

export interface StripePriceIds {
  monthly: string;
  annual: string;
}

// Stripe Price IDs. Replace these placeholders with prices from your own Stripe account.
export const STRIPE_PRICE_IDS = {
  pro: {
    monthly: 'price_PRO_MONTHLY', // €20/mo
    annual: 'price_PRO_ANNUAL',   // €192/yr
  },
  plus: {
    monthly: 'price_PLUS_MONTHLY', // €35/mo
    annual: 'price_PLUS_ANNUAL',   // €294/yr
  },
} as const;

// Legacy Stripe Price IDs for backwards compatibility
export const LEGACY_STRIPE_PRICE_IDS = {
  pro: {
    monthly: 'price_PRO_MONTHLY_LEGACY',
    annual: 'price_PRO_ANNUAL_LEGACY',
  },
  plus: {
    monthly: 'price_PLUS_MONTHLY_LEGACY',
    annual: 'price_PLUS_ANNUAL_LEGACY',
    legacy: 'price_PLUS_LEGACY',
  },
} as const;

// Plan Pricing
export const PLAN_PRICING: Record<Exclude<PlanType, 'trial' | 'enterprise'>, PlanPricing> = {
  free: {
    monthly: 0,
    annual: 0,
    annualTotal: 0,
    savings: 0,
    currency: '€',
  },
  pro: {
    monthly: 20,
    annual: 16, // per month when billed annually
    annualTotal: 192, // €16 * 12
    savings: 20, // 20% savings
    currency: '€',
  },
  plus: {
    monthly: 35,
    annual: 24.50, // per month when billed annually
    annualTotal: 294, // €24.50 * 12
    savings: 30, // 30% savings
    currency: '€',
  },
};

// Plan Features
export const PLAN_FEATURES: Record<PlanType, PlanFeatures> = {
  free: {
    widgetLimit: 1,
    websiteCrawlPages: 10,
    features: [
      '1 AI chat widget',
      'Knowledge base',
      'Basic support desk',
      'Email support',
    ],
    description: 'Perfect for testing and small projects',
    shortDescription: 'For personal projects',
  },
  trial: {
    widgetLimit: 3,
    websiteCrawlPages: 50,
    features: [
      '3 AI chat widgets',
      'Website crawl (50 pages)',
      'Ticketing & live chat',
      'Basic analytics',
    ],
    description: '30-day free trial of Pro features',
    shortDescription: 'Trial period',
  },
  pro: {
    widgetLimit: 3,
    websiteCrawlPages: 50,
    features: [
      '3 AI chat widgets',
      'Website crawl (50 pages)',
      'Ticketing & live chat',
      'Basic analytics',
    ],
    description: 'For growing businesses',
    shortDescription: 'Up to 3 widgets',
  },
  plus: {
    widgetLimit: 5,
    websiteCrawlPages: 'unlimited',
    features: [
      'Up to 5 widgets',
      'Unlimited website crawl',
      'Advanced analytics',
      'White-label & integrations',
    ],
    description: 'For large organizations',
    shortDescription: 'Up to 5 widgets',
  },
  enterprise: {
    widgetLimit: 'unlimited',
    websiteCrawlPages: 'unlimited',
    features: [
      'Unlimited everything',
      'Dedicated support',
      'Custom integrations',
      'SLA & priority access',
    ],
    description: 'For enterprise-scale deployments',
    shortDescription: 'Unlimited widgets',
  },
};

// Helper functions
export function getPriceId(plan: 'pro' | 'plus', interval: BillingInterval): string {
  return STRIPE_PRICE_IDS[plan][interval === 'monthly' ? 'monthly' : 'annual'];
}

export function formatPrice(amount: number, currency: string = '€'): string {
  if (amount === 0) return `${currency}0`;
  // Handle decimals
  if (amount % 1 === 0) {
    return `${currency}${amount}`;
  }
  return `${currency}${amount.toFixed(2).replace('.00', '')}`;
}

export function formatPriceWithInterval(
  plan: Exclude<PlanType, 'trial' | 'enterprise'>,
  interval: BillingInterval
): string {
  const pricing = PLAN_PRICING[plan];
  const amount = interval === 'monthly' ? pricing.monthly : pricing.annual;
  return `${formatPrice(amount, pricing.currency)}/mo`;
}

export function getAnnualBillingDescription(plan: 'pro' | 'plus'): string {
  const pricing = PLAN_PRICING[plan];
  return `Billed ${formatPrice(pricing.annualTotal, pricing.currency)}/year (${pricing.savings}% off)`;
}

export function getWidgetLimitDisplay(plan: PlanType): string {
  const limit = PLAN_FEATURES[plan].widgetLimit;
  if (limit === 'unlimited') return 'Unlimited widgets';
  if (limit === 1) return '1 widget';
  return `Up to ${limit} widgets`;
}

// Map price ID to plan info (for backend use)
export function getPlanFromPriceId(priceId: string): { plan: PlanType; limit: number } | null {
  // Check current price IDs
  if (priceId === STRIPE_PRICE_IDS.pro.monthly || priceId === STRIPE_PRICE_IDS.pro.annual) {
    return { plan: 'pro', limit: 3 };
  }
  if (priceId === STRIPE_PRICE_IDS.plus.monthly || priceId === STRIPE_PRICE_IDS.plus.annual) {
    return { plan: 'plus', limit: 5 };
  }
  
  // Check legacy price IDs
  if (priceId === LEGACY_STRIPE_PRICE_IDS.pro.monthly || priceId === LEGACY_STRIPE_PRICE_IDS.pro.annual) {
    return { plan: 'pro', limit: 3 };
  }
  if (
    priceId === LEGACY_STRIPE_PRICE_IDS.plus.monthly || 
    priceId === LEGACY_STRIPE_PRICE_IDS.plus.annual ||
    priceId === LEGACY_STRIPE_PRICE_IDS.plus.legacy
  ) {
    return { plan: 'plus', limit: 5 };
  }
  
  return null;
}
