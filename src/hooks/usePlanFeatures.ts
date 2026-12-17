import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthSession } from '@/hooks/useAuthSession';

export interface PlanFeatures {
  plan_type: 'free' | 'trial' | 'pro' | 'plus';
  widget_limit: number;
  can_contact_human: boolean;
  has_advanced_support: boolean;
  loading: boolean;
}

export const usePlanFeatures = () => {
  const { user, isInitialized } = useAuthSession();
  const [planFeatures, setPlanFeatures] = useState<PlanFeatures>({
    plan_type: 'free',
    widget_limit: 1,
    can_contact_human: false,
    has_advanced_support: false,
    loading: true,
  });

  const fetchPlanFeatures = useCallback(async () => {
    if (!isInitialized) return;

    if (!user) {
      setPlanFeatures({
        plan_type: 'free',
        widget_limit: 1,
        can_contact_human: false,
        has_advanced_support: false,
        loading: false,
      });
      return;
    }

    // Prevent flicker/incorrect gating while refetching
    setPlanFeatures(prev => ({ ...prev, loading: true }));

    try {
      // Prefer reading the user's subscription row directly (works even if RPC execution is restricted)
      const { data: sub, error: subError } = await supabase
        .from('subscriptions')
        .select('plan_type, widget_limit, status, trial_ends_at')
        .eq('user_id', user.id)
        .maybeSingle();

      if (subError) throw subError;

      const rawPlan = (sub?.plan_type ?? 'free') as string;
      const planType: PlanFeatures['plan_type'] =
        rawPlan === 'trial' || rawPlan === 'pro' || rawPlan === 'plus' ? rawPlan : 'free';

      const hasAdvancedSupport = planType !== 'free';
      const canContactHuman = planType !== 'free';

      const fallbackLimit = planType === 'plus' ? 5 : planType === 'pro' || planType === 'trial' ? 3 : 1;
      const widgetLimit = sub?.widget_limit ?? fallbackLimit;

      // If subscription is not active, fall back to free capabilities
      const isActive = (sub?.status ?? 'active') === 'active';

      setPlanFeatures({
        plan_type: isActive ? planType : 'free',
        widget_limit: isActive ? widgetLimit : 1,
        can_contact_human: isActive ? canContactHuman : false,
        has_advanced_support: isActive ? hasAdvancedSupport : false,
        loading: false,
      });
    } catch (error) {
      // Fallback to RPC (for setups that rely on the function)
      try {
        const { data, error: rpcError } = await supabase.rpc('get_plan_features', {
          user_uuid: user.id,
        });

        if (rpcError) throw rpcError;

        if (data && data.length > 0) {
          const planType = data[0].plan_type as PlanFeatures['plan_type'];
          setPlanFeatures({
            plan_type: planType || 'free',
            widget_limit: data[0].widget_limit || 1,
            can_contact_human: data[0].can_contact_human || false,
            has_advanced_support: data[0].has_advanced_support || false,
            loading: false,
          });
          return;
        }
      } catch (rpcFallbackError) {
        console.error('Error fetching plan features:', rpcFallbackError);
      }

      setPlanFeatures({
        plan_type: 'free',
        widget_limit: 1,
        can_contact_human: false,
        has_advanced_support: false,
        loading: false,
      });
    }
  }, [user, isInitialized]);

  useEffect(() => {
    fetchPlanFeatures();
  }, [fetchPlanFeatures]);

  return {
    planFeatures,
    refetchPlanFeatures: fetchPlanFeatures,
  };
};
