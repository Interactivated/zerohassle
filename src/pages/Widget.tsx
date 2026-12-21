import { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Plus, CreditCard, RefreshCw, Menu, Users, Moon, Sun, MessageSquare, User, Download, Settings, Rocket } from "lucide-react";
import { DeletionRequestSection } from "@/components/DeletionRequestSection";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSubscription } from "@/hooks/useSubscription";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useTheme } from "next-themes";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SupportNotificationBadge } from "@/components/SupportNotificationBadge";
import { useWidgetAccess } from "@/hooks/useWidgetAccess";
import { UpgradePrompt, useUpgradePrompt } from "@/components/UpgradePrompt";
import { TrialBanner } from "@/components/TrialBanner";
import { AdminWidgetFilters, ViewMode, SortOption, StatusFilter } from "@/components/AdminWidgetFilters";
import { CheckoutSuccessDialog } from "@/components/CheckoutSuccessDialog";
import { PlanChangeDialog } from "@/components/PlanChangeDialog";
import { PlanChangeSuccessDialog } from "@/components/PlanChangeSuccessDialog";
import { WelcomeOnboarding } from "@/components/WelcomeOnboarding";
import { STRIPE_PRICE_IDS, PLAN_PRICING, PLAN_FEATURES, type PlanType, type BillingInterval } from "@/lib/pricing";

// Lazy load heavy view components
const WidgetGridView = lazy(() => import("@/components/WidgetGridView").then(m => ({ default: m.WidgetGridView })));
const WidgetListView = lazy(() => import("@/components/WidgetListView").then(m => ({ default: m.WidgetListView })));

interface Subscription {
  id: string;
  plan_type: string;
  status: string;
  widget_limit: number;
  current_period_end: string | null;
  created_at: string;
  trial_ends_at: string | null;
}

const calculateRemainingDays = (trialEndsAt: string | null, createdAt: string): number => {
  const endDate = trialEndsAt 
    ? new Date(trialEndsAt)
    : (() => {
        const created = new Date(createdAt);
        created.setDate(created.getDate() + 3);
        return created;
      })();
  
  const now = new Date();
  const diffTime = endDate.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

export default function Widget() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly');
  const [searchQuery, setSearchQuery] = useState("");
  const [showCheckoutSuccess, setShowCheckoutSuccess] = useState(false);
  const [isCreatingWidget, setIsCreatingWidget] = useState(false);
  const [isCheckoutLoading, setIsCheckoutLoading] = useState(false);
  
  // Plan change dialog state
  const [showPlanChangeDialog, setShowPlanChangeDialog] = useState(false);
  const [planChangeTarget, setPlanChangeTarget] = useState<{
    plan: PlanType;
    priceId: string;
    billingInterval: BillingInterval;
  } | null>(null);
  const [planChangeLoading, setPlanChangeLoading] = useState(false);
  
  // Plan change success dialog state
  const [showPlanChangeSuccess, setShowPlanChangeSuccess] = useState(false);
  const [planChangeResult, setPlanChangeResult] = useState<{
    previousPlan: PlanType;
    newPlan: PlanType;
    changeType: 'upgrade' | 'downgrade' | 'billing_change';
  } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [onboardingPreviewOpen, setOnboardingPreviewOpen] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortOption, setSortOption] = useState<SortOption>("newest");
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const { toast } = useToast();
  const { subscriptionStatus, checkSubscription, createCheckoutSession, openCustomerPortal, updateSubscriptionBilling, changeSubscriptionPlan } = useSubscription();
  const { planFeatures, refetchPlanFeatures } = usePlanFeatures();
  const { theme, setTheme } = useTheme();
  const { isOpen: upgradeOpen, feature: upgradeFeature, showUpgradePrompt, closeUpgradePrompt } = useUpgradePrompt();
  
  const { 
    widgets: accessibleWidgets, 
    isLoading: accessLoading, 
    isAdmin, 
    hasAnyAccess,
    ownedWidgetIds,
    userEmail,
    refetch: refetchWidgets 
  } = useWidgetAccess();

  const isAssignedUser = accessibleWidgets.some(w => w.accessType !== "owner");
  const configs = accessibleWidgets;

  // State to control subscription dialog visibility
  const [showSubscriptionDialog, setShowSubscriptionDialog] = useState(false);
  // Track if we should open subscription dialog after subscription loads
  const [pendingSubscriptionOpen, setPendingSubscriptionOpen] = useState(false);

  // Handle checkout success - refetch subscription state after payment
  useEffect(() => {
    const checkoutStatus = searchParams.get('checkout');
    if (checkoutStatus === 'success') {
      setShowCheckoutSuccess(true);
      setSearchParams({}, { replace: true });
      // Refetch subscription and plan features after successful checkout
      checkSubscription();
      refetchPlanFeatures();
    }
    
    // Handle ?tab=subscription from email links
    const tab = searchParams.get('tab');
    if (tab === 'subscription') {
      // Mark that we want to open the subscription dialog
      setPendingSubscriptionOpen(true);
      // Clear the query param to prevent re-opening on refresh
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams, checkSubscription, refetchPlanFeatures]);

  // Open subscription dialog once subscription data is loaded
  useEffect(() => {
    if (pendingSubscriptionOpen && subscription) {
      setShowSubscriptionDialog(true);
      setPendingSubscriptionOpen(false);
    }
  }, [pendingSubscriptionOpen, subscription]);

  useEffect(() => {
    const init = async () => {
      try {
        await fetchSubscription();
      } catch (error) {
        console.error('Error initializing:', error);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  const fetchSubscription = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        console.error('Error fetching subscription:', error);
        return;
      }

      if (!data) {
        const { data: newSub, error: insertError } = await supabase
          .from('subscriptions')
          .insert({
            user_id: user.id,
            plan_type: 'free',
            status: 'active',
            widget_limit: 1,
          })
          .select()
          .single();

        if (!insertError && newSub) {
          setSubscription(newSub);
        }
      } else {
        setSubscription(data);
      }
    } catch (e) {
      console.error('Error in fetchSubscription:', e);
    }
  };

  const handleAddNew = async () => {
    if (!isAdmin) {
      if (configs.length >= planFeatures.widget_limit) {
        showUpgradePrompt('widgets');
        return;
      }
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({
          title: "Error",
          description: "You must be logged in to create a widget",
          variant: "destructive",
        });
        return;
      }

      const tempDomain = `my-site-${user.id.slice(0, 8)}-${Date.now().toString().slice(-5)}.com`;

      const { data, error } = await supabase
        .from('widget_configurations')
        .insert({
          owner_user_id: user.id,
          domain: tempDomain,
          primary_color: '#F58220',
          position: 'bottom-right',
          greeting: 'Hi! How can we help you today?',
          auto_open: false,
          open_delay: 0,
          enabled: true,
        })
        .select()
        .single();

      if (error) throw error;

      toast({
        title: "Success",
        description: "New widget configuration created",
      });

      navigate(`/widget-config/${data.id}`);
    } catch (error) {
      console.error('Error creating config:', error);
      toast({
        title: "Error",
        description: "Failed to create configuration",
        variant: "destructive",
      });
    }
  };

  // Handler for onboarding - creates widget with user-specified domain, style, and training methods
  const handleOnboardingCreateWidget = async (
    domain: string,
    industryTemplateId?: string,
    widgetVariant?: string,
    _trainingMethods?: string[],
    whitelistedDomains?: string[]
  ) => {
    setIsCreatingWidget(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({
          title: "Error",
          description: "You must be logged in to create a widget",
          variant: "destructive",
        });
        return;
      }

      const insertData: {
        owner_user_id: string;
        domain: string;
        primary_color: string;
        position: string;
        greeting: string;
        auto_open: boolean;
        open_delay: number;
        enabled: boolean;
        widget_variant?: string;
        ai_specialization?: string;
      } = {
        owner_user_id: user.id,
        domain: domain,
        primary_color: '#F58220',
        position: 'bottom-right',
        greeting: 'Hi! How can we help you today?',
        auto_open: false,
        open_delay: 0,
        enabled: true,
        widget_variant: widgetVariant || 'bubble',
      };

      if (industryTemplateId) {
        const { getIndustryTemplate } = await import("@/lib/industryTemplates");
        const template = getIndustryTemplate(industryTemplateId);
        if (template) {
          insertData.ai_specialization = template.aiSpecialization;
        }
      }

      const { data, error } = await supabase
        .from('widget_configurations')
        .insert(insertData)
        .select()
        .single();

      if (error) throw error;

      // Insert whitelisted domains into ip_whitelist (admin action via service role edge fn or direct insert as admin)
      if (whitelistedDomains && whitelistedDomains.length > 0 && data?.id) {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            const entries = whitelistedDomains.map(d => ({ ip_address: d, description: `Onboarding whitelist for widget ${data.id}`, enabled: true }));
            await supabase.functions.invoke('admin-test-actions', {
              body: { action: 'bulk_whitelist', domains: entries },
              headers: { Authorization: `Bearer ${session.access_token}` }
            });
          }
        } catch (wlErr) {
          console.warn('Could not auto-whitelist domains (non-blocking):', wlErr);
        }
      }

      toast({
        title: "Welcome aboard! 🎉",
        description: "Your widget is ready. Let's customize it!",
      });

      // Navigate with tour parameter to trigger guided product tour
      navigate(`/widget-config/${data.id}?tour=1`);
    } catch (error) {
      console.error('Error creating config:', error);
      toast({
        title: "Error",
        description: "Failed to create widget. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsCreatingWidget(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  const handlePlanChange = async (targetPlan: 'free' | 'pro' | 'plus', priceId: string) => {
    const currentPlan = (subscription?.plan_type || 'free') as PlanType;
    
    // For users upgrading from free to a paid plan, go directly to checkout
    if (currentPlan === 'free' && targetPlan !== 'free') {
      setIsCheckoutLoading(true);
      try {
        await createCheckoutSession(priceId);
      } finally {
        // Only reset if we didn't redirect (e.g., test mode or error)
        setIsCheckoutLoading(false);
      }
      return;
    }
    
    // For any other plan change, show the confirmation dialog
    setPlanChangeTarget({
      plan: targetPlan as PlanType,
      priceId,
      billingInterval,
    });
    setShowPlanChangeDialog(true);
  };

  const handleConfirmPlanChange = async () => {
    if (!planChangeTarget) return;
    
    setPlanChangeLoading(true);
    try {
      const currentPlan = (subscription?.plan_type || 'free') as PlanType;
      const targetPlan = planChangeTarget.plan;
      
      // Determine the action type
      const planOrder: Record<PlanType, number> = { free: 0, trial: 1, pro: 2, plus: 3, enterprise: 4 };
      const isUpgrade = planOrder[targetPlan] > planOrder[currentPlan];
      const isDowngrade = planOrder[targetPlan] < planOrder[currentPlan];
      
      let action: 'upgrade' | 'downgrade' | 'billing_change';
      if (isUpgrade) {
        action = 'upgrade';
      } else if (isDowngrade) {
        action = 'downgrade';
      } else {
        action = 'billing_change';
      }
      
      const result = await changeSubscriptionPlan(planChangeTarget.priceId, action);
      
      // Close dialog on success OR if redirecting to checkout
      if (result.success || result.requireCheckout) {
        setShowPlanChangeDialog(false);
        if (result.success) {
          // Refresh subscription data from both Stripe and Supabase
          await Promise.all([fetchSubscription(), checkSubscription()]);
          refetchPlanFeatures();
          
          // Show success dialog
          setPlanChangeResult({
            previousPlan: currentPlan,
            newPlan: targetPlan,
            changeType: action,
          });
          setShowPlanChangeSuccess(true);
        }
      }
    } finally {
      setPlanChangeLoading(false);
    }
  };

  // Combined refresh handler that syncs both Stripe and Supabase subscription data
  const handleRefreshSubscription = async () => {
    setIsRefreshing(true);
    try {
      // First check Stripe subscription (which also updates Supabase)
      await checkSubscription();
      // Then fetch the updated local subscription state
      await fetchSubscription();
      // Also refresh plan features
      refetchPlanFeatures();
      
      toast({
        title: "Subscription status refreshed",
        description: "Your subscription information has been updated.",
      });
    } catch (error) {
      console.error('Error refreshing subscription:', error);
      toast({
        title: "Refresh failed",
        description: "Unable to refresh subscription status. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!confirm('Are you sure you want to delete your account? This will permanently delete all your widgets and data. This action cannot be undone.')) {
      return;
    }

    const doubleConfirm = prompt('Type "DELETE" to confirm account deletion:');
    if (doubleConfirm !== 'DELETE') {
      toast({
        title: "Cancelled",
        description: "Account deletion cancelled",
      });
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No user found');

      await supabase
        .from('widget_configurations')
        .delete()
        .eq('owner_user_id', user.id);

      await supabase
        .from('subscriptions')
        .delete()
        .eq('user_id', user.id);

      await supabase.auth.signOut();
      
      toast({
        title: "Account Deleted",
        description: "Your account and all data have been permanently deleted",
      });

      navigate("/");
    } catch (error) {
      console.error('Error deleting account:', error);
      toast({
        title: "Error",
        description: "Failed to delete account. Please contact support.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteWidget = async (widgetId: string) => {
    if (!confirm('Are you sure you want to delete this widget? This action cannot be undone.')) {
      return;
    }

    try {
      const widgetToDelete = configs.find(c => c.id === widgetId);
      const domainToRemove = widgetToDelete?.domain;

      const { error } = await supabase
        .from('widget_configurations')
        .delete()
        .eq('id', widgetId);

      if (error) throw error;

      if (domainToRemove) {
        await supabase
          .from('ip_whitelist')
          .delete()
          .eq('ip_address', domainToRemove);
      }

      toast({
        title: "Success",
        description: "Widget deleted successfully",
      });

      refetchWidgets();
    } catch (error) {
      console.error('Error deleting widget:', error);
      toast({
        title: "Error",
        description: "Failed to delete widget",
        variant: "destructive",
      });
    }
  };

  const remainingDays = subscription?.plan_type === 'trial' 
    ? calculateRemainingDays(subscription.trial_ends_at, subscription.created_at)
    : null;

  const trialProgress = remainingDays !== null 
    ? Math.min(100, ((30 - remainingDays) / 30) * 100)
    : 0;

  const uniqueOwners = useMemo(() => {
    if (!isAdmin) return [];
    const ownerMap = new Map<string, string>();
    configs.forEach(config => {
      if (config.owner_user_id && config.owner_email) {
        ownerMap.set(config.owner_user_id, config.owner_email);
      }
    });
    return Array.from(ownerMap.entries()).map(([id, email]) => ({ id, email }));
  }, [configs, isAdmin]);

  const uniquePlans = useMemo(() => {
    if (!isAdmin) return [];
    const plans = new Set<string>();
    configs.forEach(config => {
      if (config.owner_plan) {
        plans.add(config.owner_plan);
      }
    });
    return Array.from(plans).sort();
  }, [configs, isAdmin]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count++;
    if (ownerFilter !== "all") count++;
    if (planFilter !== "all") count++;
    if (statusFilter !== "all") count++;
    return count;
  }, [searchQuery, ownerFilter, planFilter, statusFilter]);

  const clearFilters = () => {
    setSearchQuery("");
    setOwnerFilter("all");
    setPlanFilter("all");
    setStatusFilter("all");
  };

  const filteredConfigs = useMemo(() => {
    let result = [...configs];
    
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(config => 
        config.domain.toLowerCase().includes(query) ||
        config.widget_title?.toLowerCase().includes(query) ||
        config.id.toLowerCase().includes(query) ||
        config.owner_email?.toLowerCase().includes(query)
      );
    }

    if (isAdmin && ownerFilter !== "all") {
      result = result.filter(config => config.owner_user_id === ownerFilter);
    }

    if (isAdmin && planFilter !== "all") {
      result = result.filter(config => config.owner_plan === planFilter);
    }

    if (isAdmin && statusFilter !== "all") {
      const isEnabled = statusFilter === "enabled";
      result = result.filter(config => config.enabled === isEnabled);
    }

    result.sort((a, b) => {
      switch (sortOption) {
        case "newest":
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        case "oldest":
          return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
        case "domain-asc":
          return a.domain.localeCompare(b.domain);
        case "domain-desc":
          return b.domain.localeCompare(a.domain);
        default:
          return 0;
      }
    });

    return result;
  }, [configs, searchQuery, ownerFilter, planFilter, statusFilter, sortOption, isAdmin]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <>
      <SEOHead
        title="Dashboard - ZeroHassle AI"
        description="Manage your AI chat widgets, monitor performance, and configure settings from your ZeroHassle dashboard."
        noIndex={true}
      />
      <div className="container max-w-6xl py-4 px-4 sm:py-8">
      {!isAdmin && subscription?.plan_type === 'trial' && remainingDays !== null && (
        <TrialBanner 
          remainingDays={remainingDays} 
          trialProgress={trialProgress}
        />
      )}
      
      <div className="mb-6 sm:mb-8">
        <div className="flex justify-between items-start mb-4">
          <div className="flex-1">
            <h1 className="text-2xl sm:text-3xl font-bold">{isAdmin ? "All Widgets" : "My Widgets"}</h1>
            <p className="text-muted-foreground mt-2 text-sm sm:text-base">
              {isAdmin ? "Manage all widgets across all users" : "Manage your chat widgets"}
            </p>
          </div>
          
          <div className="flex items-center gap-2">
            {userEmail && (
              <div className="hidden sm:flex items-center gap-2 mr-2 px-3 py-1.5 bg-muted rounded-full">
                <User className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm text-muted-foreground">{userEmail}</span>
              </div>
            )}
            {(planFeatures.has_advanced_support || isAssignedUser) && (
              <SupportNotificationBadge />
            )}
          </div>

          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[280px]">
              <div className="flex flex-col gap-4 mt-8">
                <Button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} variant="outline" className="w-full gap-2">
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  {theme === "dark" ? "Light" : "Dark"} Mode
                </Button>
                {planFeatures.loading ? (
                  <Button variant="outline" className="w-full gap-2" disabled>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading...
                  </Button>
                ) : (planFeatures.has_advanced_support || isAssignedUser) ? (
                  <Link to="/support-dashboard">
                    <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Support desk
                    </Button>
                  </Link>
                ) : (
                  <Button 
                    variant="outline" 
                    className="w-full gap-2"
                    onClick={() => {
                      showUpgradePrompt('live-chat');
                      setMobileMenuOpen(false);
                    }}
                  >
                    <MessageSquare className="w-4 h-4" />
                    Support desk
                  </Button>
                )}
                {!isAdmin && (
                  <Link to="/chat-logs">
                    <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Chat Logs
                    </Button>
                  </Link>
                )}
                {isAdmin && (
                  <>
                    <Button
                      variant="outline"
                      className="w-full gap-2"
                      onClick={() => { setOnboardingPreviewOpen(true); setMobileMenuOpen(false); }}
                    >
                      <Rocket className="w-4 h-4" />
                      Onboarding Flow
                    </Button>
                    <Link to="/admin/users">
                      <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                        <Users className="w-4 h-4" />
                        Users
                      </Button>
                    </Link>
                    <Link to="/admin/settings">
                      <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                        <Settings className="w-4 h-4" />
                        Admin Settings
                      </Button>
                    </Link>
                  </>
                )}
                <Button onClick={() => { handleAddNew(); setMobileMenuOpen(false); }} className="w-full gap-2">
                  <Plus className="w-4 h-4" />
                  New Widget
                </Button>
                <Link to="/account-settings">
                  <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                    <Settings className="w-4 h-4" />
                    Account Settings
                  </Button>
                </Link>
                {subscription && (
                  <Button 
                    variant="outline" 
                    className="w-full gap-2"
                    onClick={() => {
                      setShowSubscriptionDialog(true);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <CreditCard className="w-4 h-4" />
                    Subscription
                  </Button>
                )}
                <Button variant="outline" onClick={() => { handleLogout(); setMobileMenuOpen(false); }} className="w-full">
                  Logout
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {isAdmin && configs.length > 0 && (
        <div className="mb-6">
          <AdminWidgetFilters
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            sortOption={sortOption}
            onSortChange={setSortOption}
            ownerFilter={ownerFilter}
            onOwnerFilterChange={setOwnerFilter}
            planFilter={planFilter}
            onPlanFilterChange={setPlanFilter}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            uniqueOwners={uniqueOwners}
            uniquePlans={uniquePlans}
            activeFiltersCount={activeFiltersCount}
            onClearFilters={clearFilters}
          />
        </div>
      )}

      {configs.length === 0 ? (
        <WelcomeOnboarding
          onCreateWidget={handleOnboardingCreateWidget}
          isCreating={isCreatingWidget}
          userName={userEmail ?? undefined}
        />
      ) : filteredConfigs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <p className="text-muted-foreground mb-4">No widgets match your filters</p>
            <Button variant="outline" onClick={clearFilters}>
              Clear Filters
            </Button>
          </CardContent>
        </Card>
      ) : isAdmin ? (
        <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          {viewMode === "grid" ? (
            <WidgetGridView
              widgets={filteredConfigs}
              isAdmin={isAdmin}
              onDeleteWidget={handleDeleteWidget}
              showUnusedSection={true}
            />
          ) : (
            <WidgetListView
              widgets={filteredConfigs}
              isAdmin={isAdmin}
              onDeleteWidget={handleDeleteWidget}
              showUnusedSection={true}
            />
          )}
        </Suspense>
      ) : (
        <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          <WidgetGridView
            widgets={filteredConfigs}
            isAdmin={isAdmin}
            onDeleteWidget={handleDeleteWidget}
            showUnusedSection={false}
          />
        </Suspense>
      )}

      <UpgradePrompt
        isOpen={upgradeOpen}
        onClose={closeUpgradePrompt}
        feature={upgradeFeature}
        currentPlan={planFeatures.plan_type as 'free' | 'trial' | 'pro' | 'plus'}
      />

      <CheckoutSuccessDialog
        isOpen={showCheckoutSuccess}
        onClose={() => setShowCheckoutSuccess(false)}
      />

      {/* Subscription Management Dialog - rendered at page level for deep-linking */}
      {subscription && (
        <Dialog open={showSubscriptionDialog} onOpenChange={setShowSubscriptionDialog}>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            {isCheckoutLoading && (
              <div className="absolute inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50 rounded-lg">
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="w-8 h-8 animate-spin text-primary" />
                  <p className="text-sm font-medium">Redirecting to checkout...</p>
                </div>
              </div>
            )}
            <DialogHeader>
              <DialogTitle>Subscription Details</DialogTitle>
              <DialogDescription>
                Manage your subscription plan and usage
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold mb-2">Current Plan</h3>
                <div className="flex items-center justify-between p-3 rounded-lg bg-muted">
                  <span className="capitalize">{subscription.plan_type} Plan</span>
                  <span className={`text-xs px-2 py-1 rounded ${
                    subscription.status === 'active' 
                      ? 'bg-green-500/20 text-green-700 dark:text-green-400' 
                      : 'bg-muted-foreground/20 text-muted-foreground'
                  }`}>
                    {subscription.status}
                  </span>
                </div>
              </div>

              {subscription.plan_type === 'free' && remainingDays !== null && (
                <div>
                  <h3 className="font-semibold mb-2">Free Trial</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Days Remaining</span>
                      <span className="font-semibold">{remainingDays} days</span>
                    </div>
                    <Progress value={trialProgress} className="h-2" />
                    <p className="text-xs text-muted-foreground">
                      Trial ends on {new Date(new Date(subscription.created_at).getTime() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-semibold mb-2">Widget Usage</h3>
                <div className="p-3 rounded-lg bg-muted">
                  <div className="flex justify-between items-center">
                    <span className="text-sm">Widgets</span>
                    <span className="font-semibold">{configs.length} / {subscription.widget_limit}</span>
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <Button 
                  onClick={handleRefreshSubscription} 
                  variant="outline" 
                  size="sm"
                  className="flex-1 gap-2"
                  disabled={isRefreshing}
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                  {isRefreshing ? 'Refreshing...' : 'Refresh Status'}
                </Button>
              </div>

              {subscriptionStatus.subscribed && subscriptionStatus.product_id && (
                <div className="p-4 rounded-lg border bg-muted/50">
                  <h4 className="font-semibold mb-2">Current Subscription</h4>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Plan:</span>
                      <span className="font-medium capitalize">{subscription?.plan_type || 'N/A'}</span>
                    </div>
                    {subscriptionStatus.billing_interval && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Billing:</span>
                        <span className="font-medium capitalize">{subscriptionStatus.billing_interval}</span>
                      </div>
                    )}
                    {subscriptionStatus.subscription_end && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Renews:</span>
                        <span className="font-medium">{new Date(subscriptionStatus.subscription_end).toLocaleDateString()}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="text-center space-y-3">
                  <h4 className="font-semibold">Available Plans</h4>
                  <Tabs value={billingInterval} onValueChange={(v) => setBillingInterval(v as 'monthly' | 'annual')} className="w-full">
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="monthly">Monthly</TabsTrigger>
                      <TabsTrigger value="annual">Annual (save up to 30%)</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
                
                <div className="space-y-2">
                  <button
                    onClick={() => {
                      if (subscription.plan_type !== 'free') {
                        handlePlanChange('free', '');
                        setShowSubscriptionDialog(false);
                      }
                    }}
                    disabled={subscription.plan_type === 'free'}
                    className={`w-full p-3 rounded-lg border text-left transition-all ${
                      subscription.plan_type === 'free' 
                        ? 'border-primary bg-primary/5 cursor-default' 
                        : 'hover:border-primary/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-semibold">Free Plan</h5>
                          {subscription.plan_type === 'free' && (
                            <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-700 dark:text-green-400">active</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">1 widget</p>
                      </div>
                      <div className="text-right">
                        <div className="font-bold">€0/mo</div>
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      const priceId = billingInterval === 'monthly'
                        ? STRIPE_PRICE_IDS.pro.monthly
                        : STRIPE_PRICE_IDS.pro.annual;
                      handlePlanChange('pro', priceId);
                      setShowSubscriptionDialog(false);
                    }}
                    disabled={subscription.plan_type === 'pro' || isCheckoutLoading}
                    className={`w-full p-3 rounded-lg border text-left transition-all ${
                      subscription.plan_type === 'pro'
                        ? 'border-primary bg-primary/5 cursor-default'
                        : isCheckoutLoading
                          ? 'opacity-50 cursor-wait'
                          : 'hover:border-primary/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-semibold">Pro Plan</h5>
                          {subscription.plan_type === 'pro' && (
                            <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-700 dark:text-green-400">active</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">{PLAN_FEATURES.pro.shortDescription}</p>
                      </div>
                      <div className="text-right">
                        <div className="font-bold">
                          {billingInterval === 'monthly'
                            ? `${PLAN_PRICING.pro.currency}${PLAN_PRICING.pro.monthly}/mo`
                            : `${PLAN_PRICING.pro.currency}${PLAN_PRICING.pro.annual}/mo`}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {billingInterval === 'annual' && `Billed ${PLAN_PRICING.pro.currency}${PLAN_PRICING.pro.annualTotal}/year (${PLAN_PRICING.pro.savings}% off)`}
                        </div>
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      const priceId = billingInterval === 'monthly'
                        ? STRIPE_PRICE_IDS.plus.monthly
                        : STRIPE_PRICE_IDS.plus.annual;
                      handlePlanChange('plus', priceId);
                      setShowSubscriptionDialog(false);
                    }}
                    disabled={subscription.plan_type === 'plus' || isCheckoutLoading}
                    className={`w-full p-3 rounded-lg border text-left transition-all ${
                      subscription.plan_type === 'plus'
                        ? 'border-primary bg-primary/5 cursor-default'
                        : isCheckoutLoading
                          ? 'opacity-50 cursor-wait'
                          : 'hover:border-primary/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-semibold">Plus Plan</h5>
                          {subscription.plan_type === 'plus' && (
                            <span className="text-xs px-2 py-0.5 rounded bg-green-500/20 text-green-700 dark:text-green-400">active</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">{PLAN_FEATURES.plus.shortDescription}</p>
                      </div>
                      <div className="text-right">
                        <div className="font-bold">
                          {billingInterval === 'monthly'
                            ? `${PLAN_PRICING.plus.currency}${PLAN_PRICING.plus.monthly}/mo`
                            : `${PLAN_PRICING.plus.currency}${PLAN_PRICING.plus.annual}/mo`}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {billingInterval === 'annual' && `Billed ${PLAN_PRICING.plus.currency}${PLAN_PRICING.plus.annualTotal}/year (${PLAN_PRICING.plus.savings}% off)`}
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {subscriptionStatus.subscribed && (
                <div className="space-y-2 pt-2 border-t">
                  <Button onClick={() => { openCustomerPortal(); setShowSubscriptionDialog(false); }} className="w-full" variant="outline">
                    Manage Subscription
                  </Button>
                  <p className="text-xs text-muted-foreground text-center">
                    Change plan, update payment method, or cancel subscription
                  </p>
                </div>
              )}

              <div className="pt-2 border-t">
                <Button 
                  onClick={() => { handleDeleteAccount(); setShowSubscriptionDialog(false); }} 
                  variant="destructive" 
                  size="sm"
                  className="w-full"
                >
                  Delete Account
                </Button>
                <p className="text-xs text-muted-foreground text-center mt-1">
                  Permanently delete your account and all data
                </p>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <PlanChangeDialog
        open={showPlanChangeDialog}
        onOpenChange={setShowPlanChangeDialog}
        currentPlan={(subscription?.plan_type || 'free') as PlanType}
        targetPlan={planChangeTarget?.plan || 'free'}
        currentBillingInterval={billingInterval}
        targetBillingInterval={planChangeTarget?.billingInterval || billingInterval}
        onConfirm={handleConfirmPlanChange}
        isLoading={planChangeLoading}
      />

      {planChangeResult && (
        <PlanChangeSuccessDialog
          open={showPlanChangeSuccess}
          onClose={() => {
            setShowPlanChangeSuccess(false);
            setPlanChangeResult(null);
          }}
          previousPlan={planChangeResult.previousPlan}
          newPlan={planChangeResult.newPlan}
          changeType={planChangeResult.changeType}
        />
      )}

      {/* Admin Onboarding Flow Preview Dialog */}
      {isAdmin && (
        <Dialog open={onboardingPreviewOpen} onOpenChange={setOnboardingPreviewOpen}>
          <DialogContent className="max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Rocket className="w-5 h-5 text-primary" />
                Onboarding Flow Preview
              </DialogTitle>
              <DialogDescription>
                Preview the new user onboarding experience. No widget will be created.
              </DialogDescription>
            </DialogHeader>
            <WelcomeOnboarding
              onCreateWidget={async () => {
                setOnboardingPreviewOpen(false);
              }}
              isCreating={false}
              isPreview={true}
              userName={userEmail ?? undefined}
              skipWelcome={false}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
    </>
  );
}
