import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Check, X, ArrowRight, ArrowDown, Loader2 } from "lucide-react";
import { PLAN_PRICING, PLAN_FEATURES, type PlanType, type BillingInterval } from "@/lib/pricing";

interface PlanChangeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPlan: PlanType;
  targetPlan: PlanType;
  currentBillingInterval: BillingInterval;
  targetBillingInterval: BillingInterval;
  onConfirm: () => Promise<void>;
  isLoading?: boolean;
}

// Feature comparison data structure
interface FeatureComparison {
  feature: string;
  current: boolean | string | number;
  target: boolean | string | number;
  isGain: boolean;
  isLoss: boolean;
}

export function PlanChangeDialog({
  open,
  onOpenChange,
  currentPlan,
  targetPlan,
  currentBillingInterval,
  targetBillingInterval,
  onConfirm,
  isLoading = false,
}: PlanChangeDialogProps) {
  const [confirming, setConfirming] = useState(false);

  // Determine if this is an upgrade or downgrade
  const planOrder: Record<PlanType, number> = {
    free: 0,
    trial: 1,
    pro: 2,
    plus: 3,
    enterprise: 4,
  };

  const isUpgrade = planOrder[targetPlan] > planOrder[currentPlan];
  const isDowngrade = planOrder[targetPlan] < planOrder[currentPlan];
  const isSamePlan = targetPlan === currentPlan;
  const isBillingChange = isSamePlan && currentBillingInterval !== targetBillingInterval;

  // Get pricing for current and target plans
  const getCurrentPrice = () => {
    if (currentPlan === 'trial' || currentPlan === 'enterprise') return 0;
    const pricing = PLAN_PRICING[currentPlan as keyof typeof PLAN_PRICING];
    return currentBillingInterval === 'monthly' ? pricing.monthly : pricing.annual;
  };

  const getTargetPrice = () => {
    if (targetPlan === 'trial' || targetPlan === 'enterprise') return 0;
    const pricing = PLAN_PRICING[targetPlan as keyof typeof PLAN_PRICING];
    return targetBillingInterval === 'monthly' ? pricing.monthly : pricing.annual;
  };

  const currentPrice = getCurrentPrice();
  const targetPrice = getTargetPrice();
  const priceDifference = targetPrice - currentPrice;

  // Get features for comparison
  const currentFeatures = PLAN_FEATURES[currentPlan];
  const targetFeatures = PLAN_FEATURES[targetPlan];

  // Build feature comparison list
  const getFeatureComparisons = (): FeatureComparison[] => {
    const comparisons: FeatureComparison[] = [];

    // Widget limit comparison
    const currentWidgetLimit = currentFeatures.widgetLimit === 'unlimited' ? Infinity : currentFeatures.widgetLimit;
    const targetWidgetLimit = targetFeatures.widgetLimit === 'unlimited' ? Infinity : targetFeatures.widgetLimit;
    comparisons.push({
      feature: 'Widget limit',
      current: currentFeatures.widgetLimit === 'unlimited' ? 'Unlimited' : currentFeatures.widgetLimit,
      target: targetFeatures.widgetLimit === 'unlimited' ? 'Unlimited' : targetFeatures.widgetLimit,
      isGain: targetWidgetLimit > currentWidgetLimit,
      isLoss: targetWidgetLimit < currentWidgetLimit,
    });

    // Website crawl pages comparison
    const currentCrawl = currentFeatures.websiteCrawlPages === 'unlimited' ? Infinity : currentFeatures.websiteCrawlPages;
    const targetCrawl = targetFeatures.websiteCrawlPages === 'unlimited' ? Infinity : targetFeatures.websiteCrawlPages;
    comparisons.push({
      feature: 'Website crawl pages',
      current: currentFeatures.websiteCrawlPages === 'unlimited' ? 'Unlimited' : currentFeatures.websiteCrawlPages,
      target: targetFeatures.websiteCrawlPages === 'unlimited' ? 'Unlimited' : targetFeatures.websiteCrawlPages,
      isGain: targetCrawl > currentCrawl,
      isLoss: targetCrawl < currentCrawl,
    });

    // Additional feature comparisons based on plan
    const keyFeatures = [
      { name: 'Live chat support', plans: ['pro', 'plus', 'enterprise', 'trial'] },
      { name: 'Ticketing system', plans: ['pro', 'plus', 'enterprise', 'trial'] },
      { name: 'Basic analytics', plans: ['pro', 'plus', 'enterprise', 'trial'] },
      { name: 'Advanced analytics', plans: ['plus', 'enterprise'] },
      { name: 'White-label branding', plans: ['plus', 'enterprise'] },
      { name: 'Integrations', plans: ['plus', 'enterprise'] },
      { name: 'Dedicated support', plans: ['enterprise'] },
      { name: 'Custom SLA', plans: ['enterprise'] },
    ];

    keyFeatures.forEach(({ name, plans }) => {
      const currentHas = plans.includes(currentPlan);
      const targetHas = plans.includes(targetPlan);
      if (currentHas !== targetHas) {
        comparisons.push({
          feature: name,
          current: currentHas,
          target: targetHas,
          isGain: targetHas && !currentHas,
          isLoss: currentHas && !targetHas,
        });
      }
    });

    return comparisons;
  };

  const featureComparisons = getFeatureComparisons();
  const gains = featureComparisons.filter(f => f.isGain);
  const losses = featureComparisons.filter(f => f.isLoss);

  const handleConfirm = async () => {
    setConfirming(true);
    try {
      await onConfirm();
    } finally {
      setConfirming(false);
    }
  };

  const getTitle = () => {
    if (isBillingChange) {
      return `Switch to ${targetBillingInterval === 'annual' ? 'Annual' : 'Monthly'} Billing`;
    }
    if (isUpgrade) {
      return `Upgrade to ${targetPlan.charAt(0).toUpperCase() + targetPlan.slice(1)}`;
    }
    if (isDowngrade) {
      return `Downgrade to ${targetPlan.charAt(0).toUpperCase() + targetPlan.slice(1)}`;
    }
    return 'Change Plan';
  };

  const getDescription = () => {
    if (isBillingChange) {
      const savings = PLAN_PRICING[targetPlan as keyof typeof PLAN_PRICING]?.savings || 0;
      if (targetBillingInterval === 'annual') {
        return `Switch to annual billing and save ${savings}% on your subscription.`;
      }
      return 'Switch to monthly billing for more flexibility.';
    }
    if (isUpgrade) {
      return 'Get more features and higher limits with this plan.';
    }
    if (isDowngrade) {
      return 'You will lose access to some features with this plan.';
    }
    return '';
  };

  const formatPlanName = (plan: PlanType) => plan.charAt(0).toUpperCase() + plan.slice(1);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            {isUpgrade && <ArrowRight className="w-5 h-5 text-primary" />}
            {isDowngrade && <ArrowDown className="w-5 h-5 text-destructive" />}
            {getTitle()}
          </AlertDialogTitle>
          <AlertDialogDescription>{getDescription()}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-4">
          {/* Plan Change Summary */}
          <div className="bg-muted p-4 rounded-lg space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-sm font-medium">Current Plan</span>
              <span className="text-sm">
                {formatPlanName(currentPlan)} ({currentBillingInterval}) - €{currentPrice}/mo
              </span>
            </div>
            <div className="h-px bg-border" />
            <div className="flex justify-between items-center">
              <span className="text-sm font-medium">New Plan</span>
              <span className={`text-sm font-semibold ${isUpgrade ? 'text-primary' : isDowngrade ? 'text-destructive' : ''}`}>
                {formatPlanName(targetPlan)} ({targetBillingInterval}) - €{targetPrice}/mo
              </span>
            </div>
            {priceDifference !== 0 && (
              <>
                <div className="h-px bg-border" />
                <div className="flex justify-between items-center">
                  <span className="text-sm font-medium">Price Difference</span>
                  <span className={`text-sm font-semibold ${priceDifference > 0 ? 'text-destructive' : 'text-primary'}`}>
                    {priceDifference > 0 ? '+' : ''}€{priceDifference.toFixed(2)}/mo
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Features You'll Gain */}
          {gains.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-primary flex items-center gap-2">
                <Check className="w-4 h-4" />
                {isUpgrade ? "Features You'll Gain" : "What's Included"}
              </h4>
              <ul className="space-y-1.5 pl-6">
                {gains.map((gain, idx) => (
                  <li key={idx} className="text-sm flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    <span>
                      {gain.feature}
                      {typeof gain.target === 'number' || typeof gain.target === 'string' ? (
                        <span className="text-muted-foreground ml-1">
                          ({String(gain.current)} → <span className="text-primary font-medium">{String(gain.target)}</span>)
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Features You'll Lose */}
          {losses.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-destructive flex items-center gap-2">
                <X className="w-4 h-4" />
                Features You'll Lose
              </h4>
              <ul className="space-y-1.5 pl-6">
                {losses.map((loss, idx) => (
                  <li key={idx} className="text-sm flex items-center gap-2 text-muted-foreground">
                    <X className="w-3.5 h-3.5 text-destructive flex-shrink-0" />
                    <span>
                      {loss.feature}
                      {typeof loss.current === 'number' || typeof loss.current === 'string' ? (
                        <span className="ml-1">
                          ({String(loss.current)} → <span className="text-destructive">{String(loss.target)}</span>)
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Important Notes */}
          <div className="text-xs text-muted-foreground space-y-1 pt-2 border-t">
            {isUpgrade && (
              <p>• You will be charged a prorated amount for the remainder of your current billing period.</p>
            )}
            {isDowngrade && (
              <>
                <p>• Your current plan will remain active until the end of your billing period.</p>
                <p>• After that, you'll be moved to the {formatPlanName(targetPlan)} plan.</p>
              </>
            )}
            {isBillingChange && targetBillingInterval === 'annual' && (
              <p>• You will be charged the full annual amount and save {PLAN_PRICING[targetPlan as keyof typeof PLAN_PRICING]?.savings || 0}%.</p>
            )}
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={confirming || isLoading}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={confirming || isLoading}
            className={isDowngrade ? 'bg-destructive hover:bg-destructive/90' : ''}
          >
            {(confirming || isLoading) && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {isUpgrade && 'Confirm Upgrade'}
            {isDowngrade && 'Confirm Downgrade'}
            {isBillingChange && 'Switch Billing'}
            {!isUpgrade && !isDowngrade && !isBillingChange && 'Confirm'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
