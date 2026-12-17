import { describe, it, expect } from "vitest";
import {
  getPriceId,
  formatPrice,
  formatPriceWithInterval,
  getAnnualBillingDescription,
  getWidgetLimitDisplay,
  getPlanFromPriceId,
  STRIPE_PRICE_IDS,
  LEGACY_STRIPE_PRICE_IDS,
  PLAN_PRICING,
  PLAN_FEATURES,
} from "../pricing";

describe("Pricing Configuration", () => {
  describe("STRIPE_PRICE_IDS", () => {
    it("should have price IDs for pro plan", () => {
      expect(STRIPE_PRICE_IDS.pro.monthly).toBeDefined();
      expect(STRIPE_PRICE_IDS.pro.annual).toBeDefined();
    });

    it("should have price IDs for plus plan", () => {
      expect(STRIPE_PRICE_IDS.plus.monthly).toBeDefined();
      expect(STRIPE_PRICE_IDS.plus.annual).toBeDefined();
    });
  });

  describe("PLAN_PRICING", () => {
    it("should have correct free plan pricing", () => {
      expect(PLAN_PRICING.free.monthly).toBe(0);
      expect(PLAN_PRICING.free.annual).toBe(0);
      expect(PLAN_PRICING.free.annualTotal).toBe(0);
    });

    it("should have correct pro plan pricing", () => {
      expect(PLAN_PRICING.pro.monthly).toBe(20);
      expect(PLAN_PRICING.pro.annual).toBe(16);
      expect(PLAN_PRICING.pro.savings).toBe(20);
    });

    it("should have correct plus plan pricing", () => {
      expect(PLAN_PRICING.plus.monthly).toBe(35);
      expect(PLAN_PRICING.plus.annual).toBe(24.50);
      expect(PLAN_PRICING.plus.savings).toBe(30);
    });
  });

  describe("PLAN_FEATURES", () => {
    it("should have correct widget limits for each plan", () => {
      expect(PLAN_FEATURES.free.widgetLimit).toBe(1);
      expect(PLAN_FEATURES.trial.widgetLimit).toBe(3);
      expect(PLAN_FEATURES.pro.widgetLimit).toBe(3);
      expect(PLAN_FEATURES.plus.widgetLimit).toBe(5);
      expect(PLAN_FEATURES.enterprise.widgetLimit).toBe("unlimited");
    });

    it("should have features array for each plan", () => {
      Object.values(PLAN_FEATURES).forEach((plan) => {
        expect(Array.isArray(plan.features)).toBe(true);
        expect(plan.features.length).toBeGreaterThan(0);
      });
    });
  });
});

describe("getPriceId", () => {
  it("should return monthly price ID for pro plan", () => {
    expect(getPriceId("pro", "monthly")).toBe(STRIPE_PRICE_IDS.pro.monthly);
  });

  it("should return annual price ID for pro plan", () => {
    expect(getPriceId("pro", "annual")).toBe(STRIPE_PRICE_IDS.pro.annual);
  });

  it("should return monthly price ID for plus plan", () => {
    expect(getPriceId("plus", "monthly")).toBe(STRIPE_PRICE_IDS.plus.monthly);
  });

  it("should return annual price ID for plus plan", () => {
    expect(getPriceId("plus", "annual")).toBe(STRIPE_PRICE_IDS.plus.annual);
  });
});

describe("formatPrice", () => {
  it("should format zero correctly", () => {
    expect(formatPrice(0)).toBe("€0");
  });

  it("should format whole numbers without decimals", () => {
    expect(formatPrice(20)).toBe("€20");
    expect(formatPrice(35)).toBe("€35");
  });

  it("should format decimal numbers correctly", () => {
    expect(formatPrice(24.50)).toBe("€24.50");
    expect(formatPrice(16.99)).toBe("€16.99");
  });

  it("should use custom currency symbol", () => {
    expect(formatPrice(100, "$")).toBe("$100");
    expect(formatPrice(50.99, "£")).toBe("£50.99");
  });
});

describe("formatPriceWithInterval", () => {
  it("should format monthly price with /mo suffix", () => {
    expect(formatPriceWithInterval("pro", "monthly")).toBe("€20/mo");
    expect(formatPriceWithInterval("plus", "monthly")).toBe("€35/mo");
  });

  it("should format annual price (per month) with /mo suffix", () => {
    expect(formatPriceWithInterval("pro", "annual")).toBe("€16/mo");
    expect(formatPriceWithInterval("plus", "annual")).toBe("€24.50/mo");
  });

  it("should format free plan correctly", () => {
    expect(formatPriceWithInterval("free", "monthly")).toBe("€0/mo");
    expect(formatPriceWithInterval("free", "annual")).toBe("€0/mo");
  });
});

describe("getAnnualBillingDescription", () => {
  it("should return correct description for pro plan", () => {
    const description = getAnnualBillingDescription("pro");
    expect(description).toContain("€192");
    expect(description).toContain("20%");
  });

  it("should return correct description for plus plan", () => {
    const description = getAnnualBillingDescription("plus");
    expect(description).toContain("€294");
    expect(description).toContain("30%");
  });
});

describe("getWidgetLimitDisplay", () => {
  it("should return singular for 1 widget", () => {
    expect(getWidgetLimitDisplay("free")).toBe("1 widget");
  });

  it("should return plural with count for multiple widgets", () => {
    expect(getWidgetLimitDisplay("pro")).toBe("Up to 3 widgets");
    expect(getWidgetLimitDisplay("plus")).toBe("Up to 5 widgets");
  });

  it("should return unlimited for enterprise", () => {
    expect(getWidgetLimitDisplay("enterprise")).toBe("Unlimited widgets");
  });
});

describe("getPlanFromPriceId", () => {
  it("should return pro plan for current pro price IDs", () => {
    const result = getPlanFromPriceId(STRIPE_PRICE_IDS.pro.monthly);
    expect(result).toEqual({ plan: "pro", limit: 3 });
  });

  it("should return plus plan for current plus price IDs", () => {
    const result = getPlanFromPriceId(STRIPE_PRICE_IDS.plus.monthly);
    expect(result).toEqual({ plan: "plus", limit: 5 });
  });

  it("should return pro plan for legacy pro price IDs", () => {
    const result = getPlanFromPriceId(LEGACY_STRIPE_PRICE_IDS.pro.monthly);
    expect(result).toEqual({ plan: "pro", limit: 3 });
  });

  it("should return plus plan for legacy plus price IDs", () => {
    const result = getPlanFromPriceId(LEGACY_STRIPE_PRICE_IDS.plus.legacy);
    expect(result).toEqual({ plan: "plus", limit: 5 });
  });

  it("should return null for unknown price ID", () => {
    expect(getPlanFromPriceId("price_unknown")).toBeNull();
    expect(getPlanFromPriceId("")).toBeNull();
  });
});
