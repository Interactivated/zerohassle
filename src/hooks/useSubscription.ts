import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useAuthSession } from '@/hooks/useAuthSession';

export interface SubscriptionStatus {
  subscribed: boolean;
  product_id: string | null;
  price_id: string | null;
  subscription_end: string | null;
  subscription_start: string | null;
  billing_interval: string | null;
  loading: boolean;
}

export const useSubscription = () => {
  const { user, isInitialized } = useAuthSession();
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus>({
    subscribed: false,
    product_id: null,
    price_id: null,
    subscription_end: null,
    subscription_start: null,
    billing_interval: null,
    loading: true,
  });
  const { toast } = useToast();

  const checkSubscription = useCallback(async () => {
    if (!isInitialized) return;
    
    try {
      if (!user) {
        setSubscriptionStatus({
          subscribed: false,
          product_id: null,
          price_id: null,
          subscription_end: null,
          subscription_start: null,
          billing_interval: null,
          loading: false,
        });
        return;
      }

      const { data, error } = await supabase.functions.invoke('check-subscription');
      
      if (error) throw error;

      setSubscriptionStatus({
        subscribed: data.subscribed || false,
        product_id: data.product_id || null,
        price_id: data.price_id || null,
        subscription_end: data.subscription_end || null,
        subscription_start: data.subscription_start || null,
        billing_interval: data.billing_interval || null,
        loading: false,
      });
    } catch (error) {
      console.error('Error checking subscription:', error);
      setSubscriptionStatus(prev => ({ ...prev, loading: false }));
    }
  }, [user, isInitialized]);

  const createCheckoutSession = async (priceId: string, billingInterval: 'monthly' | 'annual' = 'monthly') => {
    try {
      if (!user) {
        toast({
          title: 'Authentication required',
          description: 'Please sign in to subscribe.',
          variant: 'destructive',
        });
        return null;
      }

      const { data, error } = await supabase.functions.invoke('create-checkout', {
        body: { 
          priceId,
          billingInterval
        },
      });

      if (error) throw error;

      // Check if payment was skipped (test mode)
      if (data?.skipped) {
        toast({
          title: 'Upgrade Successful',
          description: data.message || `Upgraded to ${data.plan} (test mode)`,
        });
        // Refresh subscription status
        await checkSubscription();
        return data;
      }

      if (data?.url) {
        window.location.href = data.url;
      }
      return data;
    } catch (error) {
      console.error('Error creating checkout session:', error);
      toast({
        title: 'Error',
        description: 'Failed to start checkout. Please try again.',
        variant: 'destructive',
      });
      return null;
    }
  };

  const openCustomerPortal = async () => {
    try {
      if (!user) {
        toast({
          title: 'Authentication required',
          description: 'Please sign in to manage your subscription.',
          variant: 'destructive',
        });
        return;
      }

      const { data, error } = await supabase.functions.invoke('customer-portal');

      if (error) throw error;

      if (data?.url) {
        window.open(data.url, '_blank');
      }
    } catch (error) {
      console.error('Error opening customer portal:', error);
      toast({
        title: 'Error',
        description: 'Failed to open billing portal. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const updateSubscriptionBilling = async (billingInterval: 'monthly' | 'annual'): Promise<boolean> => {
    try {
      if (!user) {
        toast({
          title: 'Authentication required',
          description: 'Please sign in to update your subscription.',
          variant: 'destructive',
        });
        return false;
      }

      const { data, error } = await supabase.functions.invoke('update-subscription-billing', {
        body: { billingInterval },
      });

      if (error) throw error;

      toast({
        title: 'Success',
        description: `Your subscription has been updated to ${billingInterval} billing.`,
      });

      await checkSubscription();
      return true;
    } catch (error) {
      console.error('Error updating subscription billing:', error);
      toast({
        title: 'Error',
        description: 'Failed to update subscription. Please try again.',
        variant: 'destructive',
      });
      return false;
    }
  };

  const changeSubscriptionPlan = async (
    newPriceId: string, 
    action: 'upgrade' | 'downgrade' | 'billing_change'
  ): Promise<{ success: boolean; data?: unknown; requireCheckout?: boolean }> => {
    try {
      if (!user) {
        toast({
          title: 'Authentication required',
          description: 'Please sign in to change your subscription.',
          variant: 'destructive',
        });
        return { success: false };
      }

      const { data, error } = await supabase.functions.invoke('change-subscription-plan', {
        body: { newPriceId, action },
      });

      if (error) throw error;

      // Handle case where checkout is required (non-Stripe user upgrading)
      if (data?.require_checkout) {
        // Redirect to checkout instead of showing success
        const checkoutResult = await createCheckoutSession(newPriceId);
        return { success: false, requireCheckout: true, data: checkoutResult };
      }

      // Only show success toast if the operation actually succeeded
      if (data?.success) {
        const actionMessages = {
          upgrade: 'Your subscription has been upgraded successfully.',
          downgrade: action === 'downgrade' && !newPriceId 
            ? 'Your subscription will be cancelled at the end of the billing period.' 
            : 'Your subscription has been downgraded.',
          billing_change: 'Your billing cycle has been updated.',
        };

        toast({
          title: 'Success',
          description: actionMessages[action],
        });

        await checkSubscription();
        return { success: true, data };
      }

      // If we get here, something unexpected happened
      throw new Error(data?.message || 'Unexpected response from server');
    } catch (error) {
      console.error('Error changing subscription plan:', error);
      toast({
        title: 'Error',
        description: 'Failed to change subscription. Please try again.',
        variant: 'destructive',
      });
      return { success: false };
    }
  };

  useEffect(() => {
    checkSubscription();
  }, [checkSubscription]);

  // Periodic refresh every 60 seconds
  useEffect(() => {
    if (!isInitialized || !user) return;
    
    const interval = setInterval(checkSubscription, 60000);
    return () => clearInterval(interval);
  }, [checkSubscription, isInitialized, user]);

  return {
    subscriptionStatus,
    checkSubscription,
    createCheckoutSession,
    openCustomerPortal,
    updateSubscriptionBilling,
    changeSubscriptionPlan,
  };
};
