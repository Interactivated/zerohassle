import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Check, Sparkles, Zap, Crown, ArrowRight, X } from 'lucide-react';
import { useSubscription } from '@/hooks/useSubscription';

export type UpgradeFeature = 
  | 'widgets'
  | 'ticketing'
  | 'live-chat'
  | 'support-agents'
  | 'google-drive'
  | 'ecommerce'
  | 'whitelabel'
  | 'custom-branding';

interface FeatureConfig {
  title: string;
  description: string;
  requiredPlan: 'pro' | 'plus';
  icon: React.ReactNode;
  benefits: string[];
}

const featureConfigs: Record<UpgradeFeature, FeatureConfig> = {
  widgets: {
    title: 'More Widgets',
    description: 'Create more AI chat widgets to serve multiple websites or use cases.',
    requiredPlan: 'pro',
    icon: <Sparkles className="h-6 w-6" />,
    benefits: [
      'Up to 3 widgets on Pro',
      'Unlimited widgets on Plus',
      'Different configurations per widget',
      'Separate analytics per widget',
    ],
  },
  ticketing: {
    title: 'Ticketing System',
    description: 'Let customers create support tickets for issues that need follow-up.',
    requiredPlan: 'pro',
    icon: <Zap className="h-6 w-6" />,
    benefits: [
      'Full ticket management',
      'Email notifications',
      'Priority levels',
      'Ticket history & tracking',
    ],
  },
  'live-chat': {
    title: 'Live Chat Support',
    description: 'Let your team jump into conversations when customers need human help.',
    requiredPlan: 'pro',
    icon: <Zap className="h-6 w-6" />,
    benefits: [
      'Real-time agent presence',
      'Seamless AI-to-human handoff',
      'Customer satisfaction ratings',
      'Agent performance metrics',
    ],
  },
  'support-agents': {
    title: 'Support Team',
    description: 'Add more team members to handle customer conversations.',
    requiredPlan: 'plus',
    icon: <Crown className="h-6 w-6" />,
    benefits: [
      'Up to 5 support agents',
      'Role-based permissions',
      'Agent activity tracking',
      'Team performance analytics',
    ],
  },
  'google-drive': {
    title: 'Google Drive Integration',
    description: 'Sync your knowledge base directly from Google Drive.',
    requiredPlan: 'pro',
    icon: <Zap className="h-6 w-6" />,
    benefits: [
      'Auto-sync from Drive folders',
      'Support for Docs & Sheets',
      'Real-time content updates',
      'Easy team collaboration',
    ],
  },
  ecommerce: {
    title: 'E-commerce Support',
    description: 'Train your widget with product catalogs and automate order support.',
    requiredPlan: 'plus',
    icon: <Crown className="h-6 w-6" />,
    benefits: [
      'Large product catalog support',
      'Automatic product feed sync',
      'Customer support automation',
      'Order status integration (coming soon)',
    ],
  },
  whitelabel: {
    title: 'White-label Solution',
    description: 'Remove all ZeroHassle branding for a fully custom experience.',
    requiredPlan: 'plus',
    icon: <Crown className="h-6 w-6" />,
    benefits: [
      'No ZeroHassle branding',
      'Custom domain support',
      'Branded email notifications',
      'Enterprise-grade customization',
    ],
  },
  'custom-branding': {
    title: 'Custom Branding',
    description: 'Customize colors, logos, and styling to match your brand.',
    requiredPlan: 'pro',
    icon: <Zap className="h-6 w-6" />,
    benefits: [
      'Custom color schemes',
      'Logo placement',
      'Custom welcome messages',
      'Brand-consistent experience',
    ],
  },
};
import { STRIPE_PRICE_IDS } from '@/lib/pricing';

interface UpgradePromptProps {
  isOpen: boolean;
  onClose: () => void;
  feature: UpgradeFeature;
  currentPlan?: 'free' | 'trial' | 'pro' | 'plus';
}

export const UpgradePrompt: React.FC<UpgradePromptProps> = ({
  isOpen,
  onClose,
  feature,
  currentPlan = 'free',
}) => {
  const { createCheckoutSession } = useSubscription();
  const config = featureConfigs[feature];

  const handleUpgrade = async (plan: 'pro' | 'plus') => {
    const priceId = plan === 'pro' ? STRIPE_PRICE_IDS.pro.monthly : STRIPE_PRICE_IDS.plus.monthly;
    await createCheckoutSession(priceId);
    onClose();
  };

  const getPlanBadgeVariant = (plan: 'pro' | 'plus') => {
    return plan === 'plus' ? 'default' : 'secondary';
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </button>
        
        <DialogHeader className="text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-primary-foreground">
            {config.icon}
          </div>
          
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2">
              <DialogTitle className="text-xl">{config.title}</DialogTitle>
              <Badge variant={getPlanBadgeVariant(config.requiredPlan)} className="uppercase text-xs">
                {config.requiredPlan}
              </Badge>
            </div>
            <DialogDescription className="text-base">
              {config.description}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          {config.benefits.map((benefit, index) => (
            <div key={index} className="flex items-center gap-3">
              <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10">
                <Check className="h-3 w-3 text-primary" />
              </div>
              <span className="text-sm text-muted-foreground">{benefit}</span>
            </div>
          ))}
        </div>

        <div className="mt-6 space-y-3">
          {config.requiredPlan === 'pro' && currentPlan !== 'pro' && currentPlan !== 'plus' && (
            <Button 
              onClick={() => handleUpgrade('pro')} 
              className="w-full gap-2"
              size="lg"
            >
              <Zap className="h-4 w-4" />
              Upgrade to Pro
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
          
          {(config.requiredPlan === 'plus' || (config.requiredPlan === 'pro' && currentPlan !== 'plus')) && (
            <Button 
              onClick={() => handleUpgrade('plus')} 
              variant={config.requiredPlan === 'plus' ? 'default' : 'outline'}
              className={`w-full gap-2 ${config.requiredPlan === 'plus' ? 'bg-gradient-to-r from-primary to-accent hover:opacity-90' : ''}`}
              size="lg"
            >
              <Crown className="h-4 w-4" />
              Upgrade to Plus
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
        </div>

        {(currentPlan === 'free' || currentPlan === 'trial') && (
          <p className="mt-4 text-center text-xs text-muted-foreground">
            {currentPlan === 'trial' 
              ? 'Your trial includes all features. Upgrade before it ends to keep access.'
              : 'Start with a 30-day free trial of all Pro features.'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
};

// Hook for easy usage
export const useUpgradePrompt = () => {
  const [isOpen, setIsOpen] = React.useState(false);
  const [feature, setFeature] = React.useState<UpgradeFeature>('widgets');

  const showUpgradePrompt = (featureToShow: UpgradeFeature) => {
    setFeature(featureToShow);
    setIsOpen(true);
  };

  const closeUpgradePrompt = () => {
    setIsOpen(false);
  };

  return {
    isOpen,
    feature,
    showUpgradePrompt,
    closeUpgradePrompt,
  };
};

export default UpgradePrompt;
