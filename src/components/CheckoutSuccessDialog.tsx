import React, { useEffect, useState, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Check, Sparkles, ArrowRight, Zap, Crown } from 'lucide-react';
import { useSubscription } from '@/hooks/useSubscription';

interface CheckoutSuccessDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

// Lazy load confetti only when needed (~15KB savings)
const triggerConfetti = async () => {
  const confetti = (await import('canvas-confetti')).default;
  confetti({
    particleCount: 100,
    spread: 70,
    origin: { y: 0.6 },
    colors: ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'],
  });
};

export const CheckoutSuccessDialog: React.FC<CheckoutSuccessDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const { subscriptionStatus, checkSubscription } = useSubscription();
  const [planName, setPlanName] = useState<string>('');

  const handleOpen = useCallback(async () => {
    // Trigger confetti animation (lazy loaded)
    await triggerConfetti();
    // Refresh subscription status
    checkSubscription();
  }, [checkSubscription]);

  useEffect(() => {
    if (isOpen) {
      handleOpen();
    }
  }, [isOpen, handleOpen]);

  useEffect(() => {
    if (subscriptionStatus.product_id) {
      // Determine plan name from product ID or billing interval
      if (subscriptionStatus.product_id.toLowerCase().includes('plus')) {
        setPlanName('Plus');
      } else if (subscriptionStatus.product_id.toLowerCase().includes('pro')) {
        setPlanName('Pro');
      } else {
        setPlanName('Premium');
      }
    }
  }, [subscriptionStatus.product_id]);

  const billingCycle = subscriptionStatus.billing_interval === 'year' ? 'Annual' : 'Monthly';

  const nextSteps = [
    {
      icon: <Sparkles className="h-5 w-5 text-primary" />,
      title: 'Create more widgets',
      description: planName === 'Plus' ? 'Unlimited widgets available' : 'Up to 3 widgets on Pro',
    },
    {
      icon: <Zap className="h-5 w-5 text-primary" />,
      title: 'Enable live chat',
      description: 'Let your team handle complex questions',
    },
    {
      icon: <Crown className="h-5 w-5 text-primary" />,
      title: 'Set up ticketing',
      description: 'Track and manage customer issues',
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-center space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-green-500 to-emerald-600 text-white shadow-lg">
            <Check className="h-8 w-8" strokeWidth={3} />
          </div>
          
          <div className="space-y-2">
            <DialogTitle className="text-2xl">Welcome to {planName}!</DialogTitle>
            <DialogDescription className="text-base">
              Your subscription is now active. Thank you for upgrading!
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="mt-4 rounded-lg bg-muted/50 p-4 space-y-2">
          <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
            Order Details
          </h4>
          <div className="flex justify-between items-center">
            <span className="text-foreground">Plan</span>
            <span className="font-semibold text-foreground">{planName} ({billingCycle})</span>
          </div>
          {subscriptionStatus.subscription_start && (
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Started</span>
              <span className="text-foreground">
                {new Date(subscriptionStatus.subscription_start).toLocaleDateString()}
              </span>
            </div>
          )}
          {subscriptionStatus.subscription_end && (
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Next billing</span>
              <span className="text-foreground">
                {new Date(subscriptionStatus.subscription_end).toLocaleDateString()}
              </span>
            </div>
          )}
        </div>

        <div className="mt-4 space-y-3">
          <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wide">
            Next Steps
          </h4>
          {nextSteps.map((step, index) => (
            <div key={index} className="flex items-start gap-3 p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                {step.icon}
              </div>
              <div>
                <p className="font-medium text-foreground">{step.title}</p>
                <p className="text-sm text-muted-foreground">{step.description}</p>
              </div>
            </div>
          ))}
        </div>

        <Button 
          onClick={onClose} 
          className="w-full mt-4 gap-2"
          size="lg"
        >
          Get Started
          <ArrowRight className="h-4 w-4" />
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export default CheckoutSuccessDialog;
