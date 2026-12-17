import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, ArrowUp, ArrowDown, RefreshCw } from "lucide-react";
import { PLAN_FEATURES, type PlanType } from "@/lib/pricing";

interface PlanChangeSuccessDialogProps {
  open: boolean;
  onClose: () => void;
  previousPlan: PlanType;
  newPlan: PlanType;
  changeType: 'upgrade' | 'downgrade' | 'billing_change';
}

export function PlanChangeSuccessDialog({
  open,
  onClose,
  previousPlan,
  newPlan,
  changeType,
}: PlanChangeSuccessDialogProps) {
  const formatPlanName = (plan: PlanType) => plan.charAt(0).toUpperCase() + plan.slice(1);
  
  const newPlanFeatures = PLAN_FEATURES[newPlan];
  
  const getIcon = () => {
    switch (changeType) {
      case 'upgrade':
        return <ArrowUp className="w-6 h-6" />;
      case 'downgrade':
        return <ArrowDown className="w-6 h-6" />;
      default:
        return <RefreshCw className="w-6 h-6" />;
    }
  };

  const getTitle = () => {
    switch (changeType) {
      case 'upgrade':
        return 'Upgrade Successful! 🎉';
      case 'downgrade':
        return 'Plan Changed Successfully';
      case 'billing_change':
        return 'Billing Updated Successfully';
      default:
        return 'Plan Changed Successfully';
    }
  };

  const getDescription = () => {
    switch (changeType) {
      case 'upgrade':
        return `You've successfully upgraded to the ${formatPlanName(newPlan)} plan. Your new features are now active!`;
      case 'downgrade':
        return `Your subscription has been changed. The new plan will take effect at the end of your current billing period.`;
      case 'billing_change':
        return 'Your billing cycle has been updated successfully.';
      default:
        return 'Your subscription has been updated.';
    }
  };

  const getHighlightedFeatures = () => {
    const features: string[] = [];
    
    if (newPlan === 'pro' || newPlan === 'plus' || newPlan === 'enterprise') {
      features.push('Live chat support');
      features.push('Ticketing system');
      features.push('Basic analytics');
    }
    
    if (newPlan === 'plus' || newPlan === 'enterprise') {
      features.push('Advanced analytics');
      features.push('White-label branding');
      features.push('Integrations');
    }
    
    return features.slice(0, 4);
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-center sm:text-center">
          <div className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
            changeType === 'upgrade' 
              ? 'bg-primary/10 text-primary' 
              : changeType === 'downgrade'
                ? 'bg-muted text-muted-foreground'
                : 'bg-primary/10 text-primary'
          }`}>
            {getIcon()}
          </div>
          <DialogTitle className="text-xl">{getTitle()}</DialogTitle>
          <DialogDescription className="pt-2">
            {getDescription()}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Plan Summary */}
          <div className="bg-muted/50 p-4 rounded-lg border">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Your Plan</p>
                <p className="font-semibold text-lg">{formatPlanName(newPlan)} Plan</p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Widget Limit</p>
                <p className="font-semibold text-lg">
                  {newPlanFeatures.widgetLimit === 'unlimited' ? 'Unlimited' : newPlanFeatures.widgetLimit}
                </p>
              </div>
            </div>
          </div>

          {/* Features (for upgrades) */}
          {changeType === 'upgrade' && getHighlightedFeatures().length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">What's included:</p>
              <ul className="space-y-2">
                {getHighlightedFeatures().map((feature, idx) => (
                  <li key={idx} className="flex items-center gap-2 text-sm">
                    <Check className="w-4 h-4 text-primary flex-shrink-0" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Downgrade notice */}
          {changeType === 'downgrade' && (
            <p className="text-xs text-muted-foreground text-center">
              Your current plan will remain active until the end of your billing period.
            </p>
          )}
        </div>

        <div className="flex justify-center pt-2">
          <Button onClick={onClose} className="min-w-32">
            {changeType === 'upgrade' ? 'Start Exploring' : 'Got it'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
