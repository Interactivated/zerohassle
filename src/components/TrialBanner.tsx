import React from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Clock, Sparkles, ArrowRight, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSubscription } from '@/hooks/useSubscription';

interface TrialBannerProps {
  remainingDays: number;
  trialProgress: number;
  onDismiss?: () => void;
}

export const TrialBanner: React.FC<TrialBannerProps> = ({
  remainingDays,
  trialProgress,
  onDismiss,
}) => {
  const navigate = useNavigate();
  const { createCheckoutSession } = useSubscription();

  // 30-day trial: urgency at 3 days, warning at 7 days
  const getUrgencyStyles = () => {
    if (remainingDays <= 3) {
      return {
        bgClass: 'bg-destructive/10 border-destructive/30',
        textClass: 'text-destructive',
        progressClass: 'bg-destructive',
        icon: <Clock className="h-5 w-5 text-destructive animate-pulse" />,
      };
    }
    if (remainingDays <= 7) {
      return {
        bgClass: 'bg-amber-500/10 border-amber-500/30',
        textClass: 'text-amber-600 dark:text-amber-400',
        progressClass: 'bg-amber-500',
        icon: <Clock className="h-5 w-5 text-amber-500" />,
      };
    }
    return {
      bgClass: 'bg-primary/5 border-primary/20',
      textClass: 'text-primary',
      progressClass: 'bg-primary',
      icon: <Sparkles className="h-5 w-5 text-primary" />,
    };
  };

  const styles = getUrgencyStyles();

  const getMessage = () => {
    if (remainingDays <= 0) {
      return "Your trial has expired. Upgrade now to keep all your features!";
    }
    if (remainingDays <= 1) {
      return "Your trial expires tomorrow! Upgrade now to avoid losing access.";
    }
    if (remainingDays <= 3) {
      return `Only ${remainingDays} days left in your trial. Upgrade to keep all features!`;
    }
    if (remainingDays <= 7) {
      return `${remainingDays} days left in your trial. Ready to upgrade?`;
    }
    return `You have ${remainingDays} days left to explore all Pro features. Enjoying them?`;
  };

  const handleUpgrade = async () => {
    const priceId = 'price_PRO_MONTHLY_TRIAL'; // Pro monthly
    await createCheckoutSession(priceId);
  };

  return (
    <Alert className={`mb-6 ${styles.bgClass} border relative`}>
      {onDismiss && remainingDays > 7 && (
        <button
          onClick={onDismiss}
          className="absolute right-2 top-2 p-1 rounded-sm opacity-70 hover:opacity-100 transition-opacity"
          aria-label="Dismiss banner"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 w-full pr-6">
        <div className="flex items-center gap-3 flex-1">
          {styles.icon}
          <div className="flex-1">
            <AlertDescription className={`${styles.textClass} font-medium`}>
              {getMessage()}
            </AlertDescription>
            <div className="mt-2 max-w-xs">
              <div className="flex justify-between text-xs text-muted-foreground mb-1">
                <span>Trial progress</span>
                <span>{Math.round(trialProgress)}%</span>
              </div>
              <Progress 
                value={trialProgress} 
                className="h-1.5"
              />
            </div>
          </div>
        </div>
        
        <div className="flex gap-2 w-full sm:w-auto">
          <Button 
            onClick={handleUpgrade}
            size="sm"
            className="flex-1 sm:flex-none gap-2"
          >
            <Sparkles className="h-4 w-4" />
            Upgrade Now
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Alert>
  );
};

export default TrialBanner;
