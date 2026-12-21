import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { getErrorMessage } from "@/lib/errors";
import { SupportScheduleEditor, type WeeklySchedule } from "@/components/widget/SupportScheduleEditor";
import { useNavigate, useParams, Link, useSearchParams } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";
import { ProductTour } from "@/components/ProductTour";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useOptimisticSave } from "@/hooks/useOptimisticSave";
import { Loader2, Save, ArrowLeft, Upload, Link as LinkIcon, UserPlus, Code, Menu, RefreshCw, FileText, CheckCircle, XCircle, Globe, Clock, Check, Crown, Moon, Sun, MessageSquare, Settings, Plus, CreditCard, AlertCircle, ShieldCheck, Factory, ChevronDown, BarChart2, Trash2, X, ShoppingCart, Ban } from "lucide-react";
import { INDUSTRY_TEMPLATES, getIndustryTemplate } from "@/lib/industryTemplates";
import { useTheme } from "next-themes";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useSubscription } from "@/hooks/useSubscription";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { UpgradePrompt, useUpgradePrompt } from "@/components/UpgradePrompt";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { PlanChangeDialog } from "@/components/PlanChangeDialog";
import { PlanChangeSuccessDialog } from "@/components/PlanChangeSuccessDialog";
import { SubscriptionSkeleton } from "@/components/skeletons/SubscriptionSkeleton";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";

// Lazy load heavy dialog components
const SupportAgentManager = lazy(() => import("@/components/SupportAgentManager").then(m => ({ default: m.SupportAgentManager })));
const WidgetPermissionsMatrix = lazy(() => import("@/components/WidgetPermissionsMatrix").then(m => ({ default: m.WidgetPermissionsMatrix })));

// Price mapping for all plans and billing intervals
import { 
  STRIPE_PRICE_IDS, 
  PLAN_PRICING, 
  PLAN_FEATURES,
  formatPrice,
  getAnnualBillingDescription,
  getWidgetLimitDisplay,
  type PlanType,
  type BillingInterval
} from '@/lib/pricing';
import { DEFAULT_QUICK_HELP_TILES, type QuickHelpTileConfig } from "@/components/QuickHelpTileConfig";

// Masked placeholder for existing API keys - fixed length to not reveal actual key length
const MASKED_API_KEY_PLACEHOLDER = '••••••••••••••••••••••••••••••••';

const PLAN_PRICES = {
  pro_monthly: { 
    id: STRIPE_PRICE_IDS.pro.monthly, 
    amount: PLAN_PRICING.pro.monthly, 
    currency: PLAN_PRICING.pro.currency, 
    interval: 'month',
    displayInterval: 'Monthly',
    plan: 'Pro'
  },
  pro_annual: { 
    id: STRIPE_PRICE_IDS.pro.annual, 
    amount: PLAN_PRICING.pro.annualTotal, 
    currency: PLAN_PRICING.pro.currency, 
    interval: 'year',
    displayInterval: 'Annual',
    plan: 'Pro'
  },
  plus_monthly: { 
    id: STRIPE_PRICE_IDS.plus.monthly, 
    amount: PLAN_PRICING.plus.monthly, 
    currency: PLAN_PRICING.plus.currency, 
    interval: 'month',
    displayInterval: 'Monthly',
    plan: 'Plus'
  },
  plus_annual: { 
    id: STRIPE_PRICE_IDS.plus.annual, 
    amount: PLAN_PRICING.plus.annualTotal, 
    currency: PLAN_PRICING.plus.currency, 
    interval: 'year',
    displayInterval: 'Annual',
    plan: 'Plus'
  },
};

interface WidgetConfig {
  id: string;
  domain: string;
  primary_color: string;
  position: string;
  position_desktop?: string | null;
  position_mobile?: string | null;
  greeting: string | null;
  auto_open: boolean;
  open_delay: number;
  enabled: boolean;
  google_drive_connected: boolean;
  google_drive_folder_id: string | null;
  google_drive_last_synced_at: string | null;
  website_last_synced_at: string | null;
  ai_name: string | null;
  ai_specialization: string | null;
  training_data_file_name: string | null;
  training_data_content: string | null;
  knowledge_source_website: string | null;
  crawl_exclude_paths: string[] | null;
  widget_title: string | null;
  welcome_message: string | null;
  admin_email: string | null;
  custom_ai_provider: string | null;
  custom_ai_model: string | null;
  custom_ai_api_key_name: string | null;
  custom_ai_api_key: string | null;
  use_custom_ai: boolean;
  support_online: boolean;
  support_hours: string | null;
  support_timezone?: string | null;
  support_schedule?: WeeklySchedule | null;
  schedule_label?: string | null;
  human_handoff_enabled?: boolean;
  support_inactivity_timeout: number;
  reminder_cooldown_minutes: number;
  widget_version: string;
  staging_domains: string[] | null;
  // Appearance customization
  widget_variant: string;
  widget_font: string | null;
  // AI default language
  default_language: string;
  // Email notification settings
  email_notifications_enabled: boolean;
  email_daily_recap: boolean;
  email_human_support_requests: boolean;
  daily_recap_hour: number;
  daily_recap_timezone: string;
  // Quick help tiles configuration
  quick_help_tiles: Array<{
    id: string;
    label: string;
    prompt: string;
    enabled: boolean;
    order: number;
  }>;
  // Appointment scheduling
  appointment_scheduling_enabled: boolean;
  appointment_calendar_link: string | null;
  // Feature toggles
  tickets_enabled: boolean;
  multi_chat_enabled: boolean;
  // Ecommerce feed
  ecommerce_feed_url: string | null;
  ecommerce_feed_recurrency: string;
  ecommerce_feed_sync_time: string;
  ecommerce_feed_sync_day: string | null;
  // Widget-level timezone
  timezone: string;
}

interface Subscription {
  id: string;
  plan_type: string;
  status: string;
  widget_limit: number;
  current_period_end: string | null;
  created_at: string;
}

export default function WidgetEdit() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [config, setConfig] = useState<WidgetConfig | null>(null);
  const [loading, setLoading] = useState(true);
  // saving state is now managed by useOptimisticSave
  const [csvUploading, setCsvUploading] = useState(false);
  const [csvUploadProgress, setCsvUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [csvStats, setCsvStats] = useState<{ count: number; fileName: string } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwnerOrAssigned, setIsOwnerOrAssigned] = useState(false);
  const [showCreateUserDialog, setShowCreateUserDialog] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [widgetCount, setWidgetCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly');

  // Staging vs Production config editing — independent apply-target toggles
  const [applyToProduction, setApplyToProduction] = useState<boolean>(true);
  const [applyToStaging, setApplyToStaging] = useState<boolean>(false);
  const [draftMeta, setDraftMeta] = useState<{ hasDraft: boolean; updatedAt: string | null }>({ hasDraft: false, updatedAt: null });
  const [publishingDraft, setPublishingDraft] = useState(false);
  
  // Product tour state
  const [showProductTour, setShowProductTour] = useState(false);
  const [activeTab, setActiveTab] = useState("general");
  
  // New PlanChangeDialog state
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
  
  const { toast } = useToast();
  const { createCheckoutSession, openCustomerPortal, subscriptionStatus, updateSubscriptionBilling, changeSubscriptionPlan, checkSubscription } = useSubscription();
  const { planFeatures } = usePlanFeatures();
  const { isOpen: upgradeOpen, feature: upgradeFeature, showUpgradePrompt, closeUpgradePrompt } = useUpgradePrompt();
  const isMobile = useIsMobile();
  const { theme, setTheme } = useTheme();
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInitialLoadRef = useRef(true);
  const originalConfigRef = useRef<WidgetConfig | null>(null);
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [driveSyncStatus, setDriveSyncStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showDriveFolderInput, setShowDriveFolderInput] = useState(false);
  const [syncedFiles, setSyncedFiles] = useState<Array<{ id: string; name: string; status: 'synced' | 'skipped' }>>([]);
  const [loadingSyncedFiles, setLoadingSyncedFiles] = useState(false);
  const [websiteSyncing, setWebsiteSyncing] = useState(false);
  const [websiteSyncStatus, setWebsiteSyncStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [websiteScrapedPages, setWebsiteScrapedPages] = useState<Array<{ url: string; title: string; status: 'success' | 'failed' }>>([]);
  
  // API Key validation state
  const [validatingApiKey, setValidatingApiKey] = useState(false);
  const [apiKeyValidation, setApiKeyValidation] = useState<{ valid: boolean; message: string; warning?: boolean } | null>(null);
  const [hasEnteredApiKey, setHasEnteredApiKey] = useState(false);
  const [hasExistingApiKey, setHasExistingApiKey] = useState(false);

  const validateApiKey = async () => {
    const provider = config?.custom_ai_provider?.trim();
    const apiKey = config?.custom_ai_api_key?.trim();

    if (!apiKey || !provider) {
      toast({
        title: "Missing Information",
        description: "Please enter both a provider and API key to validate.",
        variant: "destructive",
      });
      return;
    }

    setValidatingApiKey(true);
    setApiKeyValidation(null);

    try {
      const { data, error } = await supabase.functions.invoke('validate-ai-api-key', {
        body: {
          provider,
          apiKey,
          model: config?.custom_ai_model?.trim() || undefined,
        },
      });

      if (error) throw error;

      if (data.valid) {
        setApiKeyValidation({ 
          valid: true, 
          message: data.message || 'API key is valid!',
          warning: data.warning 
        });
        toast({
          title: data.warning ? "API Key Valid (with warning)" : "API Key Valid",
          description: data.message,
          variant: data.warning ? "default" : "default",
        });
      } else {
        setApiKeyValidation({ valid: false, message: data.error || 'Validation failed' });
        toast({
          title: "Invalid API Key",
          description: data.error || 'The API key could not be validated.',
          variant: "destructive",
        });
      }
    } catch (error: unknown) {
      console.error('API key validation error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Validation request failed';
      setApiKeyValidation({ valid: false, message: errorMessage });
      toast({
        title: "Validation Error",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setValidatingApiKey(false);
    }
  };

  useEffect(() => {
    console.log('[WidgetEdit] Setting up');

    const withTimeout = (p: PromiseLike<unknown>, ms = 8000) => 
      Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

    const init = async () => {
      console.log('[WidgetEdit] Init started');
      // No longer need session check - ProtectedRoute handles it
      
      try {
        // Phase A: Critical data (with timeout) - must complete before rendering
        console.log('[WidgetEdit] Fetching critical data');
        await Promise.all([
          withTimeout(fetchRoles()),
          withTimeout(fetchConfig()),
          withTimeout(fetchCsvStats()),
          withTimeout(fetchWidgetCount()),
        ]);
        console.log('[WidgetEdit] Critical data loaded');
      } catch (err) {
        console.error('[WidgetEdit] Critical data error:', err);
      } finally {
        setLoading(false);
        console.log('[WidgetEdit] Loading complete');
      }

      // Phase B: Non-blocking - runs after page renders
      fetchSubscription().catch(e => console.error('[WidgetEdit] Subscription fetch error:', e));
    };

    init();
  }, [id]);

  // Check for tour param and trigger product tour
  useEffect(() => {
    const tourParam = searchParams.get('tour');
    if (tourParam === '1' && !loading && config) {
      // Small delay to let the page render before showing tour
      const timer = setTimeout(() => {
        setShowProductTour(true);
        // Remove the tour param from URL without triggering navigation
        setSearchParams({}, { replace: true });
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [searchParams, loading, config, setSearchParams]);

  // Note: This is a UI-only check for showing/hiding admin features.
  // All admin operations are validated server-side via RLS policies and edge function checks.
  const fetchRoles = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setIsAdmin(false);
        return;
      }

      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);
      
      if (error) throw error;
      const roles = (data || []).map(r => r.role);
      setIsAdmin(roles.includes('admin'));
      console.log('[WidgetEdit] User is admin:', roles.includes('admin'));
    } catch (e) {
      console.error('[WidgetEdit] fetchRoles error:', e);
      setIsAdmin(false);
    }
  };

  const fetchConfig = async () => {
    if (!id) return;
    try {
      // SECURITY: never hydrate custom_ai_api_key into the browser state.
      // The column is revoked from authenticated/anon at the DB level, so we
      // explicitly exclude it and use a SECURITY DEFINER RPC to know whether a
      // key is configured (boolean only, never the value).
      const { data, error } = await supabase
        .from('widget_configurations')
        .select('*')
        .eq('id', id)
        .single();

      if (error) throw error;

      // An API key is considered configured when a secret name reference exists.
      const existingApiKey = !!(data.custom_ai_api_key_name && String(data.custom_ai_api_key_name).trim().length > 0);
      setHasExistingApiKey(existingApiKey);

      // Cast quick_help_tiles from JSON to typed array with fallback to defaults
      const quickHelpTiles: QuickHelpTileConfig[] = Array.isArray(data.quick_help_tiles)
        ? (data.quick_help_tiles as unknown as QuickHelpTileConfig[])
        : DEFAULT_QUICK_HELP_TILES;

      // Draft handling: if a draft exists and the widget has any staging
      // domains configured, default to Staging mode and overlay draft onto the
      // visible config. Authorized (production) domains are unaffected.
      const draftRaw = (data as Record<string, unknown>).draft_config;
      const draftObj = (draftRaw && typeof draftRaw === 'object') ? (draftRaw as Record<string, unknown>) : null;
      const hasDraft = !!(draftObj && Object.keys(draftObj).length > 0);
      const hasStagingDomains = Array.isArray(data.staging_domains) && data.staging_domains.length > 0;
      // Default targets: if staging is set up, save to staging only so changes
      // don't accidentally hit production. Otherwise default to production.
      setApplyToProduction(!hasStagingDomains);
      setApplyToStaging(hasStagingDomains);
      setDraftMeta({ hasDraft, updatedAt: (data as Record<string, unknown>).draft_updated_at as string | null });

      const baseConfig = {
        ...data,
        custom_ai_api_key: existingApiKey ? MASKED_API_KEY_PLACEHOLDER : null,
        quick_help_tiles: quickHelpTiles,
      } as WidgetConfig;

      // Always overlay the draft (if any) so the editor reflects the latest
      // pending staging changes. Production visitors are unaffected — they
      // read the row's live columns, not draft_config.
      const overlayed = draftObj
        ? { ...baseConfig, ...(draftObj as Partial<WidgetConfig>) }
        : baseConfig;

      // Show masked placeholder if API key exists, otherwise null
      setConfig(overlayed);

      // Get current user
      const { data: { user } } = await supabase.auth.getUser();
      
      // Check if current user is owner or assigned to this widget
      if (user) {
        const isOwner = data.owner_user_id === user.id;
        
        // Check if user is assigned to this widget
        const { data: assignmentData } = await supabase
          .from('user_widget_assignments')
          .select('id')
          .eq('user_id', user.id)
          .eq('widget_id', id)
          .maybeSingle();
        
        setIsOwnerOrAssigned(isOwner || !!assignmentData);
      }

      // Fetch owner email if owner_user_id exists
      if (data.owner_user_id) {
        const { data: emailData, error: emailError } = await supabase.functions.invoke('get-user-email', {
          body: { userId: data.owner_user_id, widgetId: id }
        });
        
        if (!emailError && emailData?.email) {
          setOwnerEmail(emailData.email);
        }
      } else {
        setOwnerEmail(null);
      }
    } catch (error) {
      console.error('Error fetching config:', error);
      toast({
        title: "Error",
        description: "Failed to load widget configuration",
        variant: "destructive",
      });
      navigate('/widget-config');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async () => {
    if (!newUserEmail || !newUserPassword) {
      toast({
        title: "Error",
        description: "Email and password are required",
        variant: "destructive",
      });
      return;
    }

    setCreatingUser(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-widget-admin', {
        body: {
          email: newUserEmail,
          password: newUserPassword,
          widgetId: id,
        },
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: `User ${newUserEmail} created and assigned to this widget`,
      });

      setShowCreateUserDialog(false);
      setNewUserEmail("");
      setNewUserPassword("");
      fetchConfig(); // Refresh to show new owner
    } catch (error) {
      console.error('Error creating user:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to create user"),
        variant: "destructive",
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUnassignUser = async () => {
    if (!id) return;
    if (!confirm('Are you sure you want to unassign the current administrator from this widget?')) return;

    try {
      const { error } = await supabase
        .from('widget_configurations')
        .update({ owner_user_id: null })
        .eq('id', id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Administrator unassigned from this widget",
      });

      setOwnerEmail(null);
      fetchConfig();
    } catch (error) {
      console.error('Error unassigning user:', error);
      toast({
        title: "Error",
        description: "Failed to unassign administrator",
        variant: "destructive",
      });
    }
  };

  const fetchCsvStats = async () => {
    if (!id) return;
    try {
      // Use count query to avoid the default 1000-row limit
      const { count, error: countError } = await supabase
        .from('csv_knowledge_data')
        .select('*', { count: 'exact', head: true })
        .eq('widget_id', id);

      if (countError) throw countError;

      if (count && count > 0) {
        // Fetch just one row to get the file name
        const { data: sampleRow } = await supabase
          .from('csv_knowledge_data')
          .select('file_name')
          .eq('widget_id', id)
          .limit(1)
          .single();

        setCsvStats({
          count,
          fileName: sampleRow?.file_name || 'training_data.csv'
        });
      }
    } catch (error) {
      console.error('Error fetching CSV stats:', error);
    }
  };

  const fetchSubscription = async () => {
    try {
      console.log('[WidgetEdit] Fetching subscription (non-blocking)');
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Query local subscription data only (don't call check-subscription here to avoid blocking)
      const { data, error } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (error) {
        console.error('[WidgetEdit] Error fetching subscription:', error);
        return;
      }

      if (!data) {
        // Create a default free subscription for new users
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
      console.log('[WidgetEdit] Subscription loaded');
    } catch (e) {
      console.error('[WidgetEdit] Error in fetchSubscription:', e);
    }
  };

  const fetchWidgetCount = async () => {
    try {
      const { data, error } = await supabase
        .from('widget_configurations')
        .select('id', { count: 'exact' });

      if (error) throw error;
      setWidgetCount(data?.length || 0);
    } catch (error) {
      console.error('Error fetching widget count:', error);
    }
  };

  const handleUpgradeToPremium = async (priceId: string) => {
    await createCheckoutSession(priceId);
  };

  // Helper function to get plan details from price ID
  const getPlanDetails = (priceId: string | null) => {
    if (!priceId) return null;
    const planEntry = Object.values(PLAN_PRICES).find(p => p.id === priceId);
    return planEntry || null;
  };

  // Helper function to format date
  const formatDate = (isoString: string | null) => {
    if (!isoString) return 'N/A';
    return new Date(isoString).toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });
  };

  // Helper function to calculate savings
  const calculateSavings = (monthlyPrice: number, annualPrice: number) => {
    const monthlyCost = monthlyPrice * 12;
    const savings = ((monthlyCost - annualPrice) / monthlyCost) * 100;
    return Math.round(savings);
  };


  // New unified plan change handler (matching Widget.tsx)
  const handleNewPlanChange = async (targetPlan: PlanType, priceId: string, interval: BillingInterval) => {
    const currentPlan = (subscription?.plan_type || 'free') as PlanType;
    
    // For users upgrading from free to a paid plan, go directly to checkout
    if (currentPlan === 'free' && targetPlan !== 'free') {
      await createCheckoutSession(priceId);
      return;
    }
    
    // For any other plan change, show the confirmation dialog
    setPlanChangeTarget({
      plan: targetPlan,
      priceId,
      billingInterval: interval,
    });
    setShowPlanChangeDialog(true);
  };

  const handleConfirmNewPlanChange = async () => {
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
      await checkSubscription();
      await fetchSubscription();
      toast({
        title: "Subscription status refreshed",
        description: "Your subscription information has been updated.",
      });
    } catch (error) {
      console.error('Error refreshing subscription:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Normalize domain by removing protocol, www, and trailing slashes
  const normalizeDomain = (input: string): string => {
    let domain = input.trim().toLowerCase();
    
    // Remove protocol (http://, https://)
    domain = domain.replace(/^https?:\/\//, '');
    
    // Remove www. prefix
    domain = domain.replace(/^www\./, '');
    
    // Remove trailing slashes and paths
    domain = domain.replace(/\/.*$/, '');
    
    // Remove any remaining whitespace
    domain = domain.trim();
    
    return domain;
  };

  // Validate domain format
  const isValidDomain = (domain: string): boolean => {
    if (!domain) return false;
    // Basic domain validation: alphanumeric, hyphens, dots, no consecutive dots
    const domainRegex = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
    return domainRegex.test(domain);
  };

  const handleDomainChange = (value: string) => {
    setConfig({ ...config!, domain: value });
  };

  const handleDomainBlur = () => {
    if (!config) return;
    // For multi-domain: normalize each domain individually
    const domains = config.domain.split(',').map(d => normalizeDomain(d)).filter(Boolean);
    const normalized = domains.join(',');
    if (normalized !== config.domain) {
      setConfig({ ...config, domain: normalized });
    }
  };

  // Multi-domain helpers
  const getDomainList = (): string[] => {
    if (!config?.domain) return [];
    return config.domain.split(',').map(d => d.trim()).filter(Boolean);
  };

  const addDomain = (newDomain: string) => {
    if (!config) return;
    const normalized = normalizeDomain(newDomain);
    if (!normalized || !isValidDomain(normalized)) return;
    const existing = getDomainList();
    if (existing.includes(normalized)) return;
    const updated = [...existing, normalized].join(',');
    setConfig({ ...config, domain: updated });
  };

  const removeDomain = (domainToRemove: string) => {
    if (!config) return;
    const updated = getDomainList().filter(d => d !== domainToRemove).join(',');
    setConfig({ ...config, domain: updated });
  };

  // Staging domain helpers
  const getStagingDomainList = (): string[] => {
    if (!config?.staging_domains) return [];
    return config.staging_domains;
  };

  const addStagingDomain = (newDomain: string) => {
    if (!config) return;
    const normalized = normalizeDomain(newDomain);
    if (!normalized || !isValidDomain(normalized)) return;
    const existing = getStagingDomainList();
    if (existing.includes(normalized)) return;
    setConfig({ ...config, staging_domains: [...existing, normalized] });
  };

  const removeStagingDomain = (domainToRemove: string) => {
    if (!config) return;
    setConfig({ ...config, staging_domains: getStagingDomainList().filter(d => d !== domainToRemove) });
  };

  // (editMode segmented switcher removed — apply targets are now controlled
  // by the independent applyToProduction / applyToStaging toggles below.)

  const publishDraft = useCallback(async () => {
    if (!id) return;
    setPublishingDraft(true);
    try {
      const { error } = await supabase.rpc('publish_widget_draft', { _widget_id: id });
      if (error) throw error;
      toast({ title: 'Published', description: 'Draft is now live on your authorized domains.' });
      setDraftMeta({ hasDraft: false, updatedAt: null });
      await fetchConfig();
    } catch (e: unknown) {
      console.error('publishDraft error:', e);
      toast({ title: 'Publish failed', description: e instanceof Error ? e.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setPublishingDraft(false);
    }
  }, [id, toast]);

  const discardDraft = useCallback(async () => {
    if (!id) return;
    if (!confirm('Discard all unpublished staging changes? This cannot be undone.')) return;
    setPublishingDraft(true);
    try {
      const { error } = await supabase.rpc('discard_widget_draft', { _widget_id: id });
      if (error) throw error;
      toast({ title: 'Draft discarded', description: 'Staging now mirrors production.' });
      setDraftMeta({ hasDraft: false, updatedAt: null });
      await fetchConfig();
    } catch (e: unknown) {
      console.error('discardDraft error:', e);
      toast({ title: 'Discard failed', description: e instanceof Error ? e.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setPublishingDraft(false);
    }
  }, [id, toast]);




  // Optimistic save function - performs the actual database update
  const performSave = useCallback(async (configToSave: WidgetConfig) => {
    // Validate Custom AI settings before save
    if (configToSave.use_custom_ai && !configToSave.custom_ai_provider?.trim()) {
      throw new Error('Please select an AI provider when Custom AI is enabled');
    }
    
    // Normalize all domains in the comma-separated list
    const domains = configToSave.domain.split(',').map(d => normalizeDomain(d)).filter(Boolean);
    const normalizedDomain = domains.join(',');

    // Build update payload. IMPORTANT: only write custom_ai_api_key when the user explicitly entered one.
    // This prevents accidental overwrites with null/empty values (and avoids persisting keys during normal edits).
    const updatePayload: Record<string, unknown> = {
      domain: normalizedDomain,
      primary_color: configToSave.primary_color,
      position: configToSave.position,
      position_desktop: configToSave.position_desktop || configToSave.position || 'bottom-right',
      position_mobile: configToSave.position_mobile || configToSave.position || 'bottom-right',
      greeting: configToSave.greeting,
      auto_open: configToSave.auto_open,
      open_delay: configToSave.open_delay,
      enabled: configToSave.enabled,
      google_drive_connected: configToSave.google_drive_connected,
      google_drive_folder_id: configToSave.google_drive_folder_id,
      ai_name: configToSave.ai_name,
      ai_specialization: configToSave.ai_specialization,
      training_data_file_name: configToSave.training_data_file_name,
      training_data_content: configToSave.training_data_content,
      knowledge_source_website: configToSave.knowledge_source_website,
      crawl_exclude_paths: Array.isArray(configToSave.crawl_exclude_paths)
        ? configToSave.crawl_exclude_paths.map((p) => p.trim()).filter(Boolean)
        : [],
      widget_title: configToSave.widget_title,
      welcome_message: configToSave.welcome_message,
      admin_email: configToSave.admin_email,
      custom_ai_provider: configToSave.custom_ai_provider,
      custom_ai_model: configToSave.custom_ai_model,
      custom_ai_api_key_name: configToSave.custom_ai_api_key_name,
      use_custom_ai: configToSave.use_custom_ai,
      support_online: configToSave.support_online,
      support_hours: configToSave.support_hours,
      support_timezone: configToSave.support_timezone,
      support_schedule: configToSave.support_schedule,
      schedule_label: configToSave.schedule_label,
      human_handoff_enabled: configToSave.human_handoff_enabled,
      support_inactivity_timeout: configToSave.support_inactivity_timeout,
      reminder_cooldown_minutes: configToSave.reminder_cooldown_minutes,
      widget_version: configToSave.widget_version,
      staging_domains: (configToSave.staging_domains || []).map(d => d.trim()).filter(Boolean),
      quick_help_tiles: configToSave.quick_help_tiles,
      widget_variant: configToSave.widget_variant,
      widget_font: configToSave.widget_font,
      default_language: configToSave.default_language,
      appointment_scheduling_enabled: configToSave.appointment_scheduling_enabled,
      appointment_calendar_link: configToSave.appointment_calendar_link,
      tickets_enabled: configToSave.tickets_enabled,
      multi_chat_enabled: configToSave.multi_chat_enabled,
      ecommerce_feed_url: configToSave.ecommerce_feed_url,
      ecommerce_feed_recurrency: configToSave.ecommerce_feed_recurrency,
    };

    // NOTE: The plaintext `custom_ai_api_key` column has been removed from the database.
    // API keys are now stored exclusively in the secrets manager and referenced via `custom_ai_api_key_name`.
    // The form value (configToSave.custom_ai_api_key) is only used to send to the validate-ai-api-key
    // edge function for validation/storage; it must never be persisted on widget_configurations.

    // Apply-target routing:
    // - If neither toggle is on we abort (caller's toast surfaces the reason).
    // - If production is on, write the full payload to the live columns.
    // - If staging is on, merge non-structural fields into draft_config so
    //   canary visitors see the change. When both are on, the draft mirrors
    //   the just-saved live values so staging matches production.
    if (!applyToProduction && !applyToStaging) {
      // No apply target — skip the DB write but keep local edits intact.
      toast({
        title: 'No apply target selected',
        description: 'Enable Production or Staging to save changes.',
        variant: 'destructive',
      });
      return;
    }

    // Structural / routing fields always live on the row itself so the
    // resolver and domain allow-list keep working regardless of which
    // target the user is editing for.
    const structuralUpdate = {
      domain: normalizedDomain,
      staging_domains: (configToSave.staging_domains || []).map(d => d.trim()).filter(Boolean),
      widget_version: configToSave.widget_version,
    };

    if (applyToProduction) {
      const { error } = await supabase
        .from('widget_configurations')
        .update(updatePayload)
        .eq('id', configToSave.id);
      if (error) throw error;
    } else {
      // Production frozen — still persist structural fields so domain
      // edits aren't lost.
      const { error } = await supabase
        .from('widget_configurations')
        .update(structuralUpdate)
        .eq('id', configToSave.id);
      if (error) throw error;
    }

    if (applyToStaging) {
      const { domain: _d, staging_domains: _s, widget_version: _v, ...draftFields } = updatePayload;
      const { data: existingRow } = await supabase
        .from('widget_configurations')
        .select('draft_config')
        .eq('id', configToSave.id)
        .maybeSingle();
      const previousDraft = (existingRow?.draft_config && typeof existingRow.draft_config === 'object')
        ? existingRow.draft_config as Record<string, unknown>
        : {};
      const mergedDraft = { ...previousDraft, ...draftFields };
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('widget_configurations')
        .update({
          draft_config: mergedDraft as never,
          draft_updated_at: new Date().toISOString(),
          draft_updated_by: userData?.user?.id || null,
        })
        .eq('id', configToSave.id);
      if (error) throw error;
      setDraftMeta({ hasDraft: true, updatedAt: new Date().toISOString() });
    }

    // Automatically add/update each domain in ip_whitelist
    for (const domain of domains) {
      const { data: existingWhitelist } = await supabase
        .from('ip_whitelist')
        .select('id')
        .eq('ip_address', domain)
        .maybeSingle();

      if (!existingWhitelist) {
        await supabase
          .from('ip_whitelist')
          .insert({
            ip_address: domain,
            description: `Auto-added for widget: ${configToSave.widget_title || configToSave.id}`,
            enabled: true,
          });
      }
    }

    // Mirror domains into widget_domain_aliases so the resolver can match
    // each domain individually (the legacy `domain` column stores the
    // comma-separated string for back-compat, which doesn't equality-match).
    // This is what guarantees that whitelisted domains actually serve THIS widget.
    try {
      // 1. Upsert every current domain, reassigning if a stale row points elsewhere
      for (const domain of domains) {
        const { data: existingAlias } = await supabase
          .from('widget_domain_aliases')
          .select('id, widget_id')
          .eq('domain', domain)
          .maybeSingle();

        if (!existingAlias) {
          await supabase
            .from('widget_domain_aliases')
            .insert({ widget_id: configToSave.id, domain });
        } else if (existingAlias.widget_id !== configToSave.id) {
          // Domain was previously claimed by another widget — reassign to this one
          await supabase
            .from('widget_domain_aliases')
            .update({ widget_id: configToSave.id })
            .eq('id', existingAlias.id);
        }
      }

      // 2. Prune aliases for this widget that are no longer in the domain list
      const { data: currentAliases } = await supabase
        .from('widget_domain_aliases')
        .select('id, domain')
        .eq('widget_id', configToSave.id);

      const stale = (currentAliases ?? []).filter(a => !domains.includes(a.domain));
      if (stale.length > 0) {
        await supabase
          .from('widget_domain_aliases')
          .delete()
          .in('id', stale.map(s => s.id));
      }
    } catch (aliasErr) {
      // Don't fail the whole save if alias sync hiccups — surface a soft warning.
      console.warn('[WidgetEdit] widget_domain_aliases sync warning:', aliasErr);
    }
  }, [applyToProduction, applyToStaging, toast]);

  // Rollback handler for optimistic updates
  const handleRollback = useCallback((previousConfig: WidgetConfig) => {
    setConfig(previousConfig);
    setHasUnsavedChanges(true);
  }, []);

  // Use optimistic save hook
  const { saveOptimistically, isSaving: saving } = useOptimisticSave<WidgetConfig>({
    onSave: performSave,
    onRollback: handleRollback,
    successMessage: "Widget configuration saved successfully",
    errorMessage: "Failed to save configuration",
  });

  const handleSave = useCallback(async (showToast = true) => {
    if (!config) return;
    
    // Normalize domain before saving
    // Validate all domains in multi-domain list
    const domains = config.domain.split(',').map(d => normalizeDomain(d)).filter(Boolean);
    const normalizedDomain = domains.join(',');
    
    const invalidDomains = domains.filter(d => !isValidDomain(d));
    if (invalidDomains.length > 0 || domains.length === 0) {
      toast({
        title: "Invalid Domain",
        description: domains.length === 0 
          ? "Please enter at least one valid domain" 
          : `Invalid domain(s): ${invalidDomains.join(', ')}`,
        variant: "destructive",
      });
      return;
    }
    
    // Prepare optimistic update with normalized domain
    const updatedConfig = { ...config, domain: normalizedDomain };
    
    // Optimistically update the UI immediately
    setConfig(updatedConfig);
    setHasUnsavedChanges(false);
    
    // Perform save in background with automatic rollback on failure
    const success = await saveOptimistically(config, updatedConfig, showToast);
    
    if (success) {
      // Update original config reference after successful save
      originalConfigRef.current = updatedConfig;
    }
  }, [config, toast, saveOptimistically]);

  // Track API key entry as an unsaved change
  useEffect(() => {
    if (hasEnteredApiKey && !isInitialLoadRef.current) {
      setHasUnsavedChanges(true);
    }
  }, [hasEnteredApiKey]);

  // Auto-save effect - only triggers when config actually changes from original
  useEffect(() => {
    const sanitizeForCompare = (c: WidgetConfig) => ({ 
      ...c, 
      custom_ai_api_key: c.custom_ai_api_key === MASKED_API_KEY_PLACEHOLDER ? null : c.custom_ai_api_key 
    });

    // Skip auto-save on initial load
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      // Store original config for comparison (exclude sensitive draft fields)
      if (config) {
        originalConfigRef.current = sanitizeForCompare(config);
      }
      return;
    }

    if (!config || loading) return;

    // Check if config actually changed from original (ignore custom_ai_api_key drafts)
    const currentComparable = sanitizeForCompare(config);
    const originalComparable = originalConfigRef.current
      ? sanitizeForCompare(originalConfigRef.current)
      : null;

    // Consider hasEnteredApiKey as a change indicator for custom AI tab
    const hasActualChanges = !!(originalComparable && JSON.stringify(currentComparable) !== JSON.stringify(originalComparable));

    if (!hasActualChanges && !hasEnteredApiKey) return;

    // Clear previous timeout
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }

    setHasUnsavedChanges(true);

    // Auto-save after 1.5 seconds of inactivity
    autoSaveTimeoutRef.current = setTimeout(() => {
      handleSave(false);
      // Update original config after successful save (exclude sensitive draft fields)
      originalConfigRef.current = config ? sanitizeForCompare(config) : null;
      // Reset API key entry flag after save
      setHasEnteredApiKey(false);
    }, 1500);

    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, [config, loading, handleSave, hasEnteredApiKey]);

  // Manual save handler
  const handleManualSave = () => {
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }
    handleSave(true);
    // Reset API key entry flag after manual save
    setHasEnteredApiKey(false);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !config) return;

    setCsvUploading(true);
    setCsvUploadProgress(null);

    try {
      const content = await file.text();
      const lines = content.split(/\r?\n/);
      const headerLine = lines[0];
      const dataLines = lines.slice(1).filter(l => l.trim() !== '');
      const CHUNK_SIZE = 500;
      const totalChunks = Math.ceil(dataLines.length / CHUNK_SIZE);
      let totalInserted = 0;

      for (let i = 0; i < totalChunks; i++) {
        const chunkLines = dataLines.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const chunkCsv = headerLine + '\n' + chunkLines.join('\n');

        setCsvUploadProgress({ current: i + 1, total: totalChunks });

        const { data, error } = await supabase.functions.invoke('parse-csv', {
          body: {
            csvContent: chunkCsv,
            widgetId: config.id,
            fileName: file.name,
            append: i > 0, // first chunk deletes old data; subsequent chunks append
          },
        });

        if (error) {
          console.error(`Chunk ${i + 1}/${totalChunks} failed:`, error);
          toast({
            title: "Partial Import",
            description: `Imported ${totalInserted} of ~${dataLines.length} rows before an error occurred.`,
            variant: "destructive",
          });
          break;
        }

        totalInserted += (data?.rowCount ?? 0);
      }

      setCsvStats({ count: totalInserted, fileName: file.name });

      toast({
        title: "Success",
        description: `CSV "${file.name}" uploaded: ${totalInserted} rows imported`,
      });

      fetchCsvStats();
    } catch (error) {
      console.error('Error uploading CSV:', error);
      toast({
        title: "Error",
        description: "Failed to upload CSV file",
        variant: "destructive",
      });
    } finally {
      setCsvUploading(false);
      setCsvUploadProgress(null);
      if (e.target) e.target.value = '';
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !config) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setConfig({
        ...config,
        training_data_file_name: file.name,
        training_data_content: content,
      });
      toast({
        title: "File Uploaded",
        description: `${file.name} has been loaded successfully`,
      });
    };
    reader.readAsText(file);
  };

  const handleConnectGoogleDrive = () => {
    if (!config) return;
    
    // Disconnect if currently connected
    if (config.google_drive_connected) {
      setConfig({
        ...config,
        google_drive_connected: false,
        google_drive_folder_id: null,
      });
      setShowDriveFolderInput(false);
      setDriveSyncStatus(null);
    }
  };

  const handleSyncGoogleDrive = async () => {
    if (!config) return;
    if (!config.google_drive_connected || !config.google_drive_folder_id) {
      toast({
        title: "Google Drive Sync",
        description: "Connect Google Drive and provide a folder ID before syncing.",
        variant: "destructive",
      });
      return;
    }

    setDriveSyncStatus(null);
    setDriveSyncing(true);
    setSyncedFiles([]);

    try {
      const { data, error } = await supabase.functions.invoke('sync-google-drive', {
        body: { widgetId: config.id },
      });

      if (error) throw error;

      const summary = data?.summaries?.[0];
      const filesSynced = summary?.filesSynced ?? data?.totalFilesSynced ?? 0;
      const message = filesSynced
        ? `Synced ${filesSynced} file${filesSynced === 1 ? '' : 's'} successfully.`
        : 'Sync completed successfully.';

      // Store synced files list
      if (summary?.syncedFiles && Array.isArray(summary.syncedFiles)) {
        setSyncedFiles(summary.syncedFiles);
      }

      setDriveSyncStatus({ type: 'success', message });
      
      // Update the local config with the new timestamp
      setConfig(prev => prev ? { ...prev, google_drive_last_synced_at: new Date().toISOString() } : null);
      
      toast({
        title: "Google Drive Synced",
        description: message,
      });
    } catch (error) {
      console.error('[WidgetEdit] Google Drive sync error:', error);
      const message = getErrorMessage(error, 'Failed to sync Google Drive folder.');
      setDriveSyncStatus({ type: 'error', message });
      toast({
        title: "Google Drive Sync Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setDriveSyncing(false);
    }
  };

  // Sync website knowledge source
  const handleSyncWebsite = async () => {
    if (!config) return;
    if (!config.knowledge_source_website) {
      toast({
        title: "Website Sync",
        description: "Please enter a website URL first.",
        variant: "destructive",
      });
      return;
    }

    setWebsiteSyncStatus(null);
    setWebsiteSyncing(true);
    setWebsiteScrapedPages([]);

    try {
      const { data, error } = await supabase.functions.invoke('crawl-website', {
        body: { 
          widgetId: config.id, 
          url: config.knowledge_source_website,
          maxPages: 500 
        },
      });

      if (error) throw error;

      if (data?.success) {
        const message = `Crawled ${data.pagesScraped || 0} pages successfully.`;
        setWebsiteSyncStatus({ type: 'success', message });
        
        // Store scraped pages list
        if (data.scrapedPages && Array.isArray(data.scrapedPages)) {
          setWebsiteScrapedPages(data.scrapedPages);
        }

        // Update the local config with the new timestamp
        setConfig(prev => prev ? { ...prev, website_last_synced_at: new Date().toISOString() } : null);

        toast({
          title: "Website Synced",
          description: message,
        });
      } else {
        throw new Error(data?.error || 'Unknown error');
      }
    } catch (error) {
      console.error('[WidgetEdit] Website sync error:', error);
      const message = getErrorMessage(error, 'Failed to crawl website.');
      setWebsiteSyncStatus({ type: 'error', message });
      toast({
        title: "Website Sync Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setWebsiteSyncing(false);
    }
  };

  // Load previously synced files from knowledge_documents table
  const loadSyncedFiles = useCallback(async () => {
    if (!config?.google_drive_connected || !config?.id) return;
    
    setLoadingSyncedFiles(true);
    try {
      const { data, error } = await supabase
        .from('knowledge_documents')
        .select('drive_file_id, file_name, updated_at')
        .eq('widget_id', config.id)
        .not('drive_file_id', 'is', null)
        .order('updated_at', { ascending: false });

      if (error) {
        console.error('[WidgetEdit] Error loading synced files:', error);
        return;
      }

      if (data && data.length > 0) {
        setSyncedFiles(data.map(doc => ({
          id: doc.drive_file_id!,
          name: doc.file_name,
          status: 'synced' as const
        })));
      } else {
        setSyncedFiles([]);
      }
    } catch (err) {
      console.error('[WidgetEdit] Error loading synced files:', err);
    } finally {
      setLoadingSyncedFiles(false);
    }
  }, [config?.google_drive_connected, config?.id]);

  useEffect(() => {
    if (config?.google_drive_connected) {
      loadSyncedFiles();
    }
  }, [config?.google_drive_connected, loadSyncedFiles]);

  // Load previously scraped website pages from knowledge_documents table
  const loadScrapedPages = useCallback(async () => {
    if (!config?.knowledge_source_website || !config?.id) return;
    
    try {
      const { data, error } = await supabase
        .from('knowledge_documents')
        .select('file_name, source_url, updated_at')
        .eq('widget_id', config.id)
        .eq('source_type', 'website')
        .order('updated_at', { ascending: false });

      if (error) {
        console.error('[WidgetEdit] Error loading scraped pages:', error);
        return;
      }

      if (data && data.length > 0) {
        setWebsiteScrapedPages(data.map(doc => ({
          url: doc.source_url || doc.file_name,
          title: doc.file_name,
          status: 'success' as const
        })));
      }
    } catch (err) {
      console.error('[WidgetEdit] Error loading scraped pages:', err);
    }
  }, [config?.knowledge_source_website, config?.id]);

  useEffect(() => {
    if (config?.knowledge_source_website && config?.website_last_synced_at) {
      loadScrapedPages();
    }
  }, [config?.knowledge_source_website, config?.website_last_synced_at, loadScrapedPages]);

  // Delete a single scraped page from knowledge_documents
  const handleDeleteScrapedPage = async (url: string) => {
    if (!config) return;
    try {
      const { error } = await supabase
        .from('knowledge_documents')
        .delete()
        .eq('widget_id', config.id)
        .eq('source_type', 'website')
        .eq('source_url', url);
      if (error) throw error;
      setWebsiteScrapedPages(prev => prev.filter(p => p.url !== url));
      toast({ title: "Page removed", description: "Scraped page and its embeddings have been deleted." });
    } catch (err) {
      console.error('Error deleting scraped page:', err);
      toast({ title: "Error", description: getErrorMessage(err, "Failed to remove page"), variant: "destructive" });
    }
  };

  // Delete all scraped pages
  const handleDeleteAllScrapedPages = async () => {
    if (!config) return;
    try {
      const { error } = await supabase
        .from('knowledge_documents')
        .delete()
        .eq('widget_id', config.id)
        .eq('source_type', 'website');
      if (error) throw error;
      setWebsiteScrapedPages([]);
      toast({ title: "All pages removed", description: "All scraped website pages have been deleted." });
    } catch (err) {
      console.error('Error deleting all scraped pages:', err);
      toast({ title: "Error", description: getErrorMessage(err, "Failed to remove pages"), variant: "destructive" });
    }
  };

  // Delete a single synced Drive file
  const handleDeleteSyncedFile = async (driveFileId: string, fileName: string) => {
    if (!config) return;
    try {
      // Delete from knowledge_documents (cascades to document_chunks)
      const { error } = await supabase
        .from('knowledge_documents')
        .delete()
        .eq('widget_id', config.id)
        .eq('drive_file_id', driveFileId);
      if (error) throw error;

      // Also clean up csv_knowledge_data if it was a CSV from Drive
      if (fileName.toLowerCase().endsWith('.csv') || fileName.toLowerCase().endsWith('.tsv')) {
        await supabase
          .from('csv_knowledge_data')
          .delete()
          .eq('widget_id', config.id)
          .eq('file_name', fileName);
      }

      setSyncedFiles(prev => prev.filter(f => f.id !== driveFileId));
      toast({ title: "File removed", description: `"${fileName}" and its embeddings have been deleted.` });
    } catch (err) {
      console.error('Error deleting synced file:', err);
      toast({ title: "Error", description: getErrorMessage(err, "Failed to remove file"), variant: "destructive" });
    }
  };

  // Delete all synced Drive files
  const handleDeleteAllSyncedFiles = async () => {
    if (!config) return;
    try {
      const { error } = await supabase
        .from('knowledge_documents')
        .delete()
        .eq('widget_id', config.id)
        .not('drive_file_id', 'is', null);
      if (error) throw error;

      // Also clean up any CSV data from Drive files
      for (const file of syncedFiles) {
        if (file.name.toLowerCase().endsWith('.csv') || file.name.toLowerCase().endsWith('.tsv')) {
          await supabase
            .from('csv_knowledge_data')
            .delete()
            .eq('widget_id', config.id)
            .eq('file_name', file.name);
        }
      }

      setSyncedFiles([]);
      toast({ title: "All files removed", description: "All synced Google Drive files have been deleted." });
    } catch (err) {
      console.error('Error deleting all synced files:', err);
      toast({ title: "Error", description: getErrorMessage(err, "Failed to remove files"), variant: "destructive" });
    }
  };

  // Clear all CSV knowledge data
  const handleClearCsvData = async () => {
    if (!config) return;
    try {
      const { error } = await supabase
        .from('csv_knowledge_data')
        .delete()
        .eq('widget_id', config.id);
      if (error) throw error;
      setCsvStats(null);
      toast({ title: "CSV data cleared", description: "All CSV knowledge data has been removed." });
    } catch (err) {
      console.error('Error clearing CSV data:', err);
      toast({ title: "Error", description: getErrorMessage(err, "Failed to clear CSV data"), variant: "destructive" });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  if (!config) {
    return null;
  }

  return (
    <>
      <SEOHead
        title={`${config.widget_title || config.domain || 'Widget'} Configuration - ZeroHassle AI`}
        description="Configure your AI chat widget settings, appearance, knowledge sources, and integrations."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
      {/* Navigation Bar */}
      <header className="border-b bg-card">
        <div className="container max-w-6xl py-4 px-4">
          <div className="flex items-center justify-between gap-2">
            {/* Back Button */}
            <Link to="/widget">
              <Button variant="ghost" size="sm" className="hidden sm:flex">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Back to Widgets
              </Button>
              <Button variant="ghost" size="icon" className="sm:hidden">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            
            {/* Title - Hidden on mobile when space is tight */}
            <div className="flex-1 min-w-0 hidden sm:block">
              <div className="flex items-center gap-3">
                <h1 className="text-xl md:text-2xl font-bold truncate">{config.widget_title || config.domain}</h1>
                {subscription?.plan_type === 'pro' && (
                  <span className="glass px-3 py-1 rounded-full text-xs font-semibold text-gradient whitespace-nowrap">
                    Premium
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">Widget Configuration</p>
            </div>
            
{/* Desktop Actions */}
<div className="hidden sm:flex items-center gap-2">
  <Link to={`/analytics/${id}`}>
    <Button variant="outline" size="sm" className="gap-2">
      <BarChart2 className="w-4 h-4" />
      Analytics
    </Button>
  </Link>
  {isAdmin && (
    <Button variant="outline" onClick={() => navigate(`/admin/chat-logs?widget=${id}`)}>
      Chat Logs
    </Button>
  )}
  <Button onClick={handleManualSave} disabled={saving}>
    {saving ? (
      <>
        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
        Saving...
      </>
    ) : (
      <>
        <Save className="w-4 h-4 mr-2" />
        Save Changes
      </>
    )}
  </Button>
</div>
            
            {/* Mobile Save Button */}
            <Button 
              onClick={handleManualSave} 
              disabled={saving} 
              size="sm"
              className="sm:hidden"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
            </Button>

            {/* Mobile Menu */}
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild className="sm:hidden">
                <Button variant="outline" size="icon">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[280px]">
                <div className="flex flex-col gap-4 mt-8">
                  <div>
                    <h2 className="font-bold text-lg mb-1">{config.widget_title || config.domain}</h2>
                    <p className="text-sm text-muted-foreground">Widget Configuration</p>
                  </div>
                  
                  {/* Save Changes Button */}
                  <Button onClick={() => { handleManualSave(); setMobileMenuOpen(false); }} disabled={saving} className="w-full gap-2">
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        Save Changes
                      </>
                    )}
                  </Button>

                  {/* Analytics */}
                  <Link to={`/analytics/${id}`}>
                    <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                      <BarChart2 className="w-4 h-4" />
                      Analytics
                    </Button>
                  </Link>

                  {/* Dark/Light Mode Toggle */}
                  <Button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} variant="outline" className="w-full gap-2">
                    {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    {theme === "dark" ? "Light" : "Dark"} Mode
                  </Button>

                  {/* Support desk */}
                  {planFeatures.loading ? (
                    <Button variant="outline" className="w-full gap-2" disabled>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Support desk
                    </Button>
                  ) : (planFeatures.has_advanced_support || subscription?.plan_type === 'pro' || subscription?.plan_type === 'plus' || subscription?.plan_type === 'trial') ? (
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

                  {/* Chat Logs */}
                  {isAdmin ? (
                    <Button variant="outline" onClick={() => { navigate(`/admin/chat-logs?widget=${id}`); setMobileMenuOpen(false); }} className="w-full gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Chat Logs
                    </Button>
                  ) : (
                    <Link to={`/chat-logs?widget=${id}`}>
                      <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                        <MessageSquare className="w-4 h-4" />
                        Chat Logs
                      </Button>
                    </Link>
                  )}

                  {/* New Widget */}
                  <Link to="/widget-config">
                    <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                      <Plus className="w-4 h-4" />
                      New Widget
                    </Button>
                  </Link>

                  {/* Account Settings */}
                  <Link to="/account-settings">
                    <Button onClick={() => setMobileMenuOpen(false)} variant="outline" className="w-full gap-2">
                      <Settings className="w-4 h-4" />
                      Account Settings
                    </Button>
                  </Link>

                  {/* Subscription - only for non-admins */}
                  {!isAdmin && subscription && (
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline" className="w-full gap-2">
                          <CreditCard className="w-4 h-4" />
                          Subscription
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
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
                                  : 'bg-gray-500/20 text-gray-700 dark:text-gray-400'
                              }`}>
                                {subscription.status}
                              </span>
                            </div>
                          </div>

                          <div>
                            <h3 className="font-semibold mb-2">Widget Usage</h3>
                            <div className="p-3 rounded-lg bg-muted">
                              <div className="flex justify-between items-center">
                                <span className="text-sm">Widgets</span>
                                <span className="font-semibold">{widgetCount} / {subscription.widget_limit}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-2">
                            <Button 
                              onClick={async () => {
                                setIsRefreshing(true);
                                try {
                                  await Promise.all([fetchSubscription(), checkSubscription()]);
                                  toast({ title: "Subscription status refreshed" });
                                } catch (error) {
                                  console.error('Error refreshing subscription:', error);
                                  toast({ title: "Failed to refresh status", variant: "destructive" });
                                } finally {
                                  setIsRefreshing(false);
                                }
                              }}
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
                                    handleNewPlanChange('free', '', 'monthly');
                                    setMobileMenuOpen(false);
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
                                  handleNewPlanChange('pro', priceId, billingInterval);
                                  setMobileMenuOpen(false);
                                }}
                                disabled={subscription.plan_type === 'pro'}
                                className={`w-full p-3 rounded-lg border text-left transition-all ${
                                  subscription.plan_type === 'pro'
                                    ? 'border-primary bg-primary/5 cursor-default'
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
                                  handleNewPlanChange('plus', priceId, billingInterval);
                                  setMobileMenuOpen(false);
                                }}
                                disabled={subscription.plan_type === 'plus'}
                                className={`w-full p-3 rounded-lg border text-left transition-all ${
                                  subscription.plan_type === 'plus'
                                    ? 'border-primary bg-primary/5 cursor-default'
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

                          {subscriptionStatus.subscribed && subscription.plan_type !== 'free' && (
                            <div className="space-y-2 pt-2 border-t">
                              <Button onClick={() => { openCustomerPortal(); setMobileMenuOpen(false); }} className="w-full" variant="outline">
                                Manage Subscription
                              </Button>
                              <p className="text-xs text-muted-foreground text-center">
                                Change plan, update payment method, or cancel subscription
                              </p>
                            </div>
                          )}
                        </div>
                      </DialogContent>
                    </Dialog>
                  )}

                  {/* Logout */}
                  <Button 
                    variant="outline" 
                    onClick={async () => { 
                      await supabase.auth.signOut(); 
                      navigate("/auth"); 
                      setMobileMenuOpen(false); 
                    }} 
                    className="w-full"
                  >
                    Logout
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      {/* Main Content with Tabs */}
      <div className="container max-w-6xl py-4 px-4 sm:py-8">
        {/* Apply-target status + draft management */}
        {(getStagingDomainList().length > 0 || draftMeta.hasDraft) && (() => {
          const targetClass =
            !applyToProduction && !applyToStaging
              ? 'border-destructive/40 bg-destructive/5 text-destructive'
              : applyToStaging && !applyToProduction
                ? 'border-amber-500/40 bg-amber-500/5'
                : 'border-border bg-card';
          const targetLabel =
            !applyToProduction && !applyToStaging
              ? 'Not saving — enable Production or Staging to apply changes'
              : applyToProduction && applyToStaging
                ? 'Saving to: Production + Staging'
                : applyToProduction
                  ? 'Saving to: Production only'
                  : 'Saving to: Staging only';
          return (
            <div className={`mb-4 rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${targetClass}`}>
              <span className="text-xs font-medium">{targetLabel}</span>
              {draftMeta.hasDraft && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-amber-300/90">Unpublished draft</span>
                  <Button size="sm" variant="outline" onClick={discardDraft} disabled={publishingDraft}>Discard</Button>
                  <Button size="sm" onClick={publishDraft} disabled={publishingDraft}>
                    {publishingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                    Publish to production
                  </Button>
                </div>
              )}
            </div>
          );
        })()}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="mb-6 sm:mb-8 w-full overflow-x-auto flex-wrap h-auto gap-1 p-1">
            <TabsTrigger value="general" className="flex-shrink-0">General</TabsTrigger>
            <TabsTrigger value="appearance" className="flex-shrink-0">
              <span className="hidden sm:inline">Appearance</span>
              <span className="sm:hidden">Style</span>
            </TabsTrigger>
            <TabsTrigger value="ai" className="flex-shrink-0">
              <span className="hidden sm:inline">AI Configuration</span>
              <span className="sm:hidden">AI</span>
            </TabsTrigger>
            {/* Custom AI tab hidden from navigation but TabsContent preserved */}
            <TabsTrigger value="contact" className="flex-shrink-0">Contact</TabsTrigger>
            <TabsTrigger value="knowledge" className="flex-shrink-0">
              <span className="hidden sm:inline">Knowledge Sources</span>
              <span className="sm:hidden">Knowledge</span>
            </TabsTrigger>
            
            <TabsTrigger value="integration" className="flex-shrink-0">
              <Code className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Integration</span>
            </TabsTrigger>
            {isAdmin && <TabsTrigger value="admin" className="flex-shrink-0">
              <span className="hidden sm:inline">Access Control</span>
              <span className="sm:hidden">Access</span>
            </TabsTrigger>}
          </TabsList>

          {/* General Settings */}
          <TabsContent value="general">
            <Card>
              <CardHeader>
                <CardTitle>General Settings</CardTitle>
                <CardDescription>Basic widget configuration and behavior</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Multi-Domain Support */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Authorized Domains</Label>
                      <p className="text-xs text-muted-foreground mt-1">Production environment — edits go live on these domains.</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Label htmlFor="apply-production" className="text-xs text-muted-foreground cursor-pointer">Apply changes to production</Label>
                      <Switch
                        id="apply-production"
                        checked={applyToProduction}
                        onCheckedChange={setApplyToProduction}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {getDomainList().map((domain) => (
                      <span
                        key={domain}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-muted text-sm text-foreground"
                      >
                        {domain}
                        <button
                          type="button"
                          onClick={() => removeDomain(domain)}
                          className="ml-1 text-muted-foreground hover:text-destructive transition-colors"
                          title={`Remove ${domain}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="domain"
                      placeholder="example.com"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const input = e.currentTarget;
                          addDomain(input.value);
                          input.value = '';
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const input = document.getElementById('domain') as HTMLInputElement;
                        if (input?.value) {
                          addDomain(input.value);
                          input.value = '';
                        }
                      }}
                    >
                      <Plus className="w-4 h-4 mr-1" />
                      Add
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Add all domains where this widget will be embedded. Protocol and www are removed automatically.
                  </p>
                </div>

                {/* Staging Domains (Canary) */}
                {isAdmin && (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <Label>Staging Domains (Canary)</Label>
                        <p className="text-xs text-muted-foreground mt-1">Staging environment — edits are saved as a draft served only here.</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Label htmlFor="apply-staging" className={`text-xs cursor-pointer ${getStagingDomainList().length === 0 ? 'text-muted-foreground/50' : 'text-muted-foreground'}`} title={getStagingDomainList().length === 0 ? 'Add a staging domain to enable' : undefined}>Apply changes to staging</Label>
                        <Switch
                          id="apply-staging"
                          checked={applyToStaging}
                          onCheckedChange={setApplyToStaging}
                          disabled={getStagingDomainList().length === 0}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {getStagingDomainList().map((domain) => (
                        <span
                          key={domain}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-muted text-sm text-foreground"
                        >
                          {domain}
                          <button
                            type="button"
                            onClick={() => removeStagingDomain(domain)}
                            className="ml-1 text-muted-foreground hover:text-destructive transition-colors"
                            title={`Remove ${domain}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        id="staging_domain"
                        placeholder="staging.example.com"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const input = e.currentTarget;
                            addStagingDomain(input.value);
                            input.value = '';
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          const input = document.getElementById('staging_domain') as HTMLInputElement;
                          if (input?.value) {
                            addStagingDomain(input.value);
                            input.value = '';
                          }
                        }}
                      >
                        <Plus className="w-4 h-4 mr-1" />
                        Add
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Visitors on these domains load the <strong>canary</strong> widget build <em>and</em> any unpublished staging changes. Authorized Domains always show the last <strong>published production</strong> config.
                    </p>
                  </div>
                )}


                <div className="space-y-2">
                  <Label htmlFor="widget_title">Widget Title</Label>
                  <Input
                    id="widget_title"
                    placeholder="e.g., Customer Support"
                    value={config.widget_title || ''}
                    onChange={(e) => setConfig({ ...config, widget_title: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Display name for the chat widget
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="greeting">Greeting Message</Label>
                  <Input
                    id="greeting"
                    placeholder="Hi! How can we help you today?"
                    value={config.greeting || ''}
                    onChange={(e) => setConfig({ ...config, greeting: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="welcome_message">Welcome Message (Optional)</Label>
                  <Textarea
                    id="welcome_message"
                    placeholder="A detailed welcome message shown when the chat opens..."
                    value={config.welcome_message || ''}
                    onChange={(e) => setConfig({ ...config, welcome_message: e.target.value })}
                    rows={3}
                  />
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    Widget Timezone
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Timezone used for all scheduled operations (feed syncs, daily recaps, notifications)
                  </p>
                  <Select
                    value={config.timezone || 'Europe/Amsterdam'}
                    onValueChange={(value) => setConfig({ ...config, timezone: value })}
                  >
                    <SelectTrigger className="w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="UTC">UTC</SelectItem>
                      <SelectItem value="America/New_York">America/New York</SelectItem>
                      <SelectItem value="America/Chicago">America/Chicago</SelectItem>
                      <SelectItem value="America/Denver">America/Denver</SelectItem>
                      <SelectItem value="America/Los_Angeles">America/Los Angeles</SelectItem>
                      <SelectItem value="America/Sao_Paulo">America/São Paulo</SelectItem>
                      <SelectItem value="Europe/London">Europe/London</SelectItem>
                      <SelectItem value="Europe/Paris">Europe/Paris</SelectItem>
                      <SelectItem value="Europe/Amsterdam">Europe/Amsterdam</SelectItem>
                      <SelectItem value="Europe/Berlin">Europe/Berlin</SelectItem>
                      <SelectItem value="Asia/Dubai">Asia/Dubai</SelectItem>
                      <SelectItem value="Asia/Kolkata">Asia/Kolkata</SelectItem>
                      <SelectItem value="Asia/Tokyo">Asia/Tokyo</SelectItem>
                      <SelectItem value="Asia/Shanghai">Asia/Shanghai</SelectItem>
                      <SelectItem value="Australia/Sydney">Australia/Sydney</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="enabled">Widget Enabled</Label>
                    <p className="text-sm text-muted-foreground">
                      Enable or disable the widget on your site
                    </p>
                  </div>
                  <Switch
                    id="enabled"
                    checked={config.enabled}
                    onCheckedChange={(checked) => setConfig({ ...config, enabled: checked })}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label htmlFor="auto_open">Auto-open Chat</Label>
                    <p className="text-sm text-muted-foreground">
                      Automatically open the chat widget on page load
                    </p>
                  </div>
                  <Switch
                    id="auto_open"
                    checked={config.auto_open}
                    onCheckedChange={(checked) => setConfig({ ...config, auto_open: checked })}
                  />
                </div>

                <div className="pt-4 border-t space-y-4">
                  <h4 className="text-sm font-semibold text-foreground">Feature Toggles</h4>

                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="tickets_enabled">Ticket System</Label>
                      <p className="text-sm text-muted-foreground">
                        Allow visitors to create and track support tickets
                      </p>
                    </div>
                    <Switch
                      id="tickets_enabled"
                      checked={config.tickets_enabled}
                      onCheckedChange={(checked) => setConfig({ ...config, tickets_enabled: checked })}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="multi_chat_enabled">Multiple Conversations</Label>
                      <p className="text-sm text-muted-foreground">
                        Allow visitors to have multiple chat conversations
                      </p>
                    </div>
                    <Switch
                      id="multi_chat_enabled"
                      checked={config.multi_chat_enabled}
                      onCheckedChange={(checked) => setConfig({ ...config, multi_chat_enabled: checked })}
                    />
                  </div>
                </div>

                {config.auto_open && (
                  <div className="space-y-2">
                    <Label htmlFor="open_delay">Auto-open Delay (ms)</Label>
                    <Input
                      id="open_delay"
                      type="number"
                      min="0"
                      value={config.open_delay}
                      onChange={(e) =>
                        setConfig({ ...config, open_delay: parseInt(e.target.value) || 0 })
                      }
                    />
                  </div>
                )}

              </CardContent>
            </Card>
          </TabsContent>

          {/* Appearance Settings */}
          <TabsContent value="appearance">
            <Card>
              <CardHeader>
                <CardTitle>Appearance Settings</CardTitle>
                <CardDescription>Customize the look, color, font, and position of your widget</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Widget Variant Selection */}
                <div className="space-y-3">
                  <Label>Widget Launcher Style</Label>
                  <p className="text-xs text-muted-foreground">
                    Choose how the chat launcher appears on your website
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {/* Bubble variant */}
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, widget_variant: 'bubble' })}
                      className={`relative p-4 rounded-lg border-2 text-left transition-all ${
                        config.widget_variant === 'bubble' 
                          ? 'border-primary bg-primary/5' 
                          : 'border-muted hover:border-primary/50'
                      }`}
                    >
                      {config.widget_variant === 'bubble' && (
                        <Check className="absolute top-2 right-2 h-4 w-4 text-primary" />
                      )}
                      <div className="flex flex-col items-center gap-2">
                        <div 
                          className="h-12 w-12 rounded-full flex items-center justify-center shadow-md"
                          style={{ backgroundColor: config.primary_color }}
                        >
                          <MessageSquare className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-sm font-medium">Circle Bubble</span>
                        <span className="text-xs text-muted-foreground text-center">Classic floating chat icon</span>
                      </div>
                    </button>
                    {/* Pill variant */}
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, widget_variant: 'pill' })}
                      className={`relative p-4 rounded-lg border-2 text-left transition-all ${
                        config.widget_variant === 'pill' 
                          ? 'border-primary bg-primary/5' 
                          : 'border-muted hover:border-primary/50'
                      }`}
                    >
                      {config.widget_variant === 'pill' && (
                        <Check className="absolute top-2 right-2 h-4 w-4 text-primary" />
                      )}
                      <div className="flex flex-col items-center gap-2">
                        <div 
                          className="h-10 px-4 rounded-full flex items-center gap-2 shadow-md"
                          style={{ backgroundColor: config.primary_color }}
                        >
                          <MessageSquare className="h-4 w-4 text-white" />
                          <span className="text-white text-xs font-medium whitespace-nowrap">Chat</span>
                        </div>
                        <span className="text-sm font-medium">Pill Button</span>
                        <span className="text-xs text-muted-foreground text-center">Icon with short label</span>
                      </div>
                    </button>
                    {/* Text Bar variant */}
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, widget_variant: 'text-bar' })}
                      className={`relative p-4 rounded-lg border-2 text-left transition-all ${
                        config.widget_variant === 'text-bar' 
                          ? 'border-primary bg-primary/5' 
                          : 'border-muted hover:border-primary/50'
                      }`}
                    >
                      {config.widget_variant === 'text-bar' && (
                        <Check className="absolute top-2 right-2 h-4 w-4 text-primary" />
                      )}
                      <div className="flex flex-col items-center gap-2">
                        <div 
                          className="h-10 px-4 rounded-xl flex items-center gap-2 shadow-md"
                          style={{ backgroundColor: config.primary_color }}
                        >
                          <span className="text-white text-xs font-medium whitespace-nowrap">Let me know if you need help</span>
                        </div>
                        <span className="text-sm font-medium">Text Bar</span>
                        <span className="text-xs text-muted-foreground text-center">Friendly text prompt, no icon</span>
                      </div>
                    </button>
                    {/* Dark Minimal variant */}
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, widget_variant: 'dark-minimal', tickets_enabled: false, multi_chat_enabled: false })}
                      className={`relative p-4 rounded-lg border-2 text-left transition-all ${
                        config.widget_variant === 'dark-minimal' 
                          ? 'border-primary bg-primary/5' 
                          : 'border-muted hover:border-primary/50'
                      }`}
                    >
                      {config.widget_variant === 'dark-minimal' && (
                        <Check className="absolute top-2 right-2 h-4 w-4 text-primary" />
                      )}
                      <div className="flex flex-col items-center gap-2">
                        <div 
                          className="h-12 w-12 rounded-full flex items-center justify-center shadow-md bg-[#1a1b2e]"
                        >
                          <ChevronDown className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-sm font-medium">Dark Minimal</span>
                        <span className="text-xs text-muted-foreground text-center">Dark chat-only, no tickets</span>
                      </div>
                    </button>
                    {/* Atlas Dark variant (modern dark theme, same flows as Dark Minimal) */}
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, widget_variant: 'atlas-dark' })}
                      className={`relative p-4 rounded-lg border-2 text-left transition-all ${
                        config.widget_variant === 'atlas-dark'
                          ? 'border-primary bg-primary/5'
                          : 'border-muted hover:border-primary/50'
                      }`}
                    >
                      {config.widget_variant === 'atlas-dark' && (
                        <Check className="absolute top-2 right-2 h-4 w-4 text-primary" />
                      )}
                      <div className="flex flex-col items-center gap-2">
                        <div className="h-12 w-12 rounded-full flex items-center justify-center shadow-md bg-[#2363d1] ring-2 ring-[#2363d1]/30 ring-offset-2 ring-offset-[#0b1020]">
                          <MessageSquare className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-sm font-medium">Atlas Dark</span>
                        <span className="text-xs text-muted-foreground text-center">Modern dark theme with smooth motion</span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Color Picker */}
                <div className="space-y-2 pt-4 border-t">
                  <Label htmlFor="primary_color">Primary Color</Label>
                  <div className="flex gap-4 items-center">
                    <Input
                      id="primary_color"
                      type="color"
                      value={config.primary_color}
                      onChange={(e) => setConfig({ ...config, primary_color: e.target.value })}
                      className="w-16 h-12 p-1 cursor-pointer"
                    />
                    <Input
                      type="text"
                      value={config.primary_color}
                      onChange={(e) => setConfig({ ...config, primary_color: e.target.value })}
                      className="flex-1"
                      placeholder="#F58220"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Click the color swatch to pick any color, or enter a hex code. This is used for the widget button and all accent elements.
                  </p>
                  {/* Quick color presets */}
                  <div className="flex flex-wrap gap-2 mt-2">
                    {['#F58220', '#1E3A8A', '#22C55E', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F59E0B', '#6366F1', '#0EA5E9'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setConfig({ ...config, primary_color: color })}
                        className={`w-8 h-8 rounded-full border-2 transition-transform hover:scale-110 ${
                          config.primary_color.toLowerCase() === color.toLowerCase() ? 'border-foreground scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: color }}
                        title={color}
                      />
                    ))}
                  </div>
                </div>

                {/* Font Selector */}
                <div className="space-y-2 pt-4 border-t">
                  <Label htmlFor="widget_font">Widget Font</Label>
                  <Select
                    value={config.widget_font || 'system'}
                    onValueChange={(value) => setConfig({ ...config, widget_font: value === 'system' ? null : value })}
                  >
                    <SelectTrigger id="widget_font">
                      <SelectValue placeholder="System Default" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="system">System Default</SelectItem>
                      <SelectItem value="Inter">Inter</SelectItem>
                      <SelectItem value="Roboto">Roboto</SelectItem>
                      <SelectItem value="Open Sans">Open Sans</SelectItem>
                      <SelectItem value="Lato">Lato</SelectItem>
                      <SelectItem value="Poppins">Poppins</SelectItem>
                      <SelectItem value="Montserrat">Montserrat</SelectItem>
                      <SelectItem value="Nunito">Nunito</SelectItem>
                      <SelectItem value="Raleway">Raleway</SelectItem>
                      <SelectItem value="Source Sans 3">Source Sans 3</SelectItem>
                      <SelectItem value="PT Sans">PT Sans</SelectItem>
                      <SelectItem value="Merriweather">Merriweather</SelectItem>
                      <SelectItem value="Playfair Display">Playfair Display</SelectItem>
                      <SelectItem value="Noto Sans">Noto Sans</SelectItem>
                      <SelectItem value="Ubuntu">Ubuntu</SelectItem>
                      <SelectItem value="Fira Sans">Fira Sans</SelectItem>
                      <SelectItem value="Work Sans">Work Sans</SelectItem>
                      <SelectItem value="DM Sans">DM Sans</SelectItem>
                      <SelectItem value="Manrope">Manrope</SelectItem>
                      <SelectItem value="Space Grotesk">Space Grotesk</SelectItem>
                      <SelectItem value="Plus Jakarta Sans">Plus Jakarta Sans</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Choose a Google Font to use across the entire chat widget. Leave as "System Default" to inherit the host site's font.
                  </p>
                  {config.widget_font && (
                    <p className="text-sm mt-1" style={{ fontFamily: `'${config.widget_font}', sans-serif` }}>
                      Preview: The quick brown fox jumps over the lazy dog
                    </p>
                  )}
                </div>

                {/* Widget Position — separate desktop / mobile launcher placement */}
                <div className="space-y-4 pt-4 border-t">
                  <div>
                    <Label className="text-base font-medium">Launcher Position</Label>
                    <p className="text-xs text-muted-foreground mt-1">
                      Choose where the chat launcher appears on desktop and mobile independently.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="position_desktop">Desktop launcher position</Label>
                    <Select
                      value={config.position_desktop || config.position || 'bottom-right'}
                      onValueChange={(value) =>
                        setConfig({
                          ...config,
                          position_desktop: value,
                          // Keep legacy `position` mirrored to desktop for back-compat with older widget bundles
                          position: value,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="bottom-right">Bottom Right</SelectItem>
                        <SelectItem value="bottom-left">Bottom Left</SelectItem>
                        <SelectItem value="top-right">Top Right</SelectItem>
                        <SelectItem value="top-left">Top Left</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="position_mobile">Mobile launcher position</Label>
                    <Select
                      value={config.position_mobile || config.position || 'bottom-right'}
                      onValueChange={(value) =>
                        setConfig({ ...config, position_mobile: value })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="bottom-right">Bottom Right</SelectItem>
                        <SelectItem value="bottom-left">Bottom Left</SelectItem>
                        <SelectItem value="bottom-right-above-cart">Bottom Right (above cart)</SelectItem>
                        <SelectItem value="side-tab-right-center">Side Tab Right Center</SelectItem>
                        <SelectItem value="right-edge-peek">Right edge peek (half-bubble)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Quick Help Tiles Configuration */}
                <div className="space-y-4 pt-6 border-t">
                  <div>
                    <Label className="text-base font-medium">Quick Help Tiles</Label>
                    <p className="text-sm text-muted-foreground mt-1">
                      Customize which quick help options appear when visitors open the chat widget
                    </p>
                  </div>
                  
                  {config.quick_help_tiles && config.quick_help_tiles.length > 0 && (
                    <div className="space-y-2">
                      {[...config.quick_help_tiles]
                        .sort((a, b) => a.order - b.order)
                        .map((tile, index) => (
                          <div
                            key={tile.id}
                            className={`flex items-center gap-3 p-3 rounded-lg border ${
                              !tile.enabled ? "opacity-60 bg-muted/50" : "bg-card"
                            }`}
                          >
                            <span className="text-sm font-medium flex-1">{tile.label}</span>
                            <Switch
                              checked={tile.enabled}
                              onCheckedChange={(checked) => {
                                const updated = config.quick_help_tiles.map(t =>
                                  t.id === tile.id ? { ...t, enabled: checked } : t
                                );
                                setConfig({ ...config, quick_help_tiles: updated });
                              }}
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* AI Configuration */}
          <TabsContent value="ai">
            <Card>
              <CardHeader>
                <CardTitle>AI Configuration</CardTitle>
                <CardDescription>Configure the AI assistant's behavior and personality</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="ai_name">AI Name</Label>
                  <Input
                    id="ai_name"
                    placeholder="e.g., Sarah"
                    value={config.ai_name || ''}
                    onChange={(e) => setConfig({ ...config, ai_name: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    How the AI introduces itself to users
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="industry_template">
                    <div className="flex items-center gap-2">
                      <Factory className="h-4 w-4" />
                      Industry Template
                    </div>
                  </Label>
                  <Select
                    value=""
                    onValueChange={(value) => {
                      const template = getIndustryTemplate(value);
                      if (template && config) {
                        setConfig({
                          ...config,
                          ai_specialization: template.aiSpecialization,
                        });
                        toast({
                          title: "Industry Template Applied",
                          description: `"${template.label}" best practices loaded into AI Specialization. You can further customize below.`,
                        });
                      }
                    }}
                  >
                    <SelectTrigger id="industry_template">
                      <SelectValue placeholder="Select an industry to apply a template..." />
                    </SelectTrigger>
                    <SelectContent>
                      {INDUSTRY_TEMPLATES.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Choose an industry to pre-configure the AI with best practices. This will replace the current AI Specialization text.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ai_specialization">AI Specialization</Label>
                  <Textarea
                    id="ai_specialization"
                    placeholder="e.g., I am specialized in customer support for e-commerce"
                    value={config.ai_specialization || ''}
                    onChange={(e) => setConfig({ ...config, ai_specialization: e.target.value })}
                    rows={8}
                  />
                  <p className="text-xs text-muted-foreground">
                    What the AI is specialized in for this specific website. Select an industry template above or write your own.
                  </p>
                </div>

                {/* Default Language */}
                <div className="space-y-2 pt-4 border-t">
                  <Label htmlFor="default_language">
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4" />
                      Default Language
                    </div>
                  </Label>
                  <Select
                    value={config.default_language || 'en'}
                    onValueChange={(value) => setConfig({ ...config, default_language: value })}
                  >
                    <SelectTrigger id="default_language">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="en">English</SelectItem>
                      <SelectItem value="nl">Dutch (Nederlands)</SelectItem>
                      <SelectItem value="de">German (Deutsch)</SelectItem>
                      <SelectItem value="fr">French (Français)</SelectItem>
                      <SelectItem value="es">Spanish (Español)</SelectItem>
                      <SelectItem value="it">Italian (Italiano)</SelectItem>
                      <SelectItem value="pt">Portuguese (Português)</SelectItem>
                      <SelectItem value="pl">Polish (Polski)</SelectItem>
                      <SelectItem value="sv">Swedish (Svenska)</SelectItem>
                      <SelectItem value="da">Danish (Dansk)</SelectItem>
                      <SelectItem value="no">Norwegian (Norsk)</SelectItem>
                      <SelectItem value="fi">Finnish (Suomi)</SelectItem>
                      <SelectItem value="ja">Japanese (日本語)</SelectItem>
                      <SelectItem value="zh">Chinese (中文)</SelectItem>
                      <SelectItem value="ko">Korean (한국어)</SelectItem>
                      <SelectItem value="ar">Arabic (العربية)</SelectItem>
                      <SelectItem value="hi">Hindi (हिन्दी)</SelectItem>
                      <SelectItem value="ru">Russian (Русский)</SelectItem>
                      <SelectItem value="tr">Turkish (Türkçe)</SelectItem>
                      <SelectItem value="uk">Ukrainian (Українська)</SelectItem>
                      <SelectItem value="cs">Czech (Čeština)</SelectItem>
                      <SelectItem value="ro">Romanian (Română)</SelectItem>
                      <SelectItem value="hu">Hungarian (Magyar)</SelectItem>
                      <SelectItem value="el">Greek (Ελληνικά)</SelectItem>
                      <SelectItem value="th">Thai (ภาษาไทย)</SelectItem>
                      <SelectItem value="vi">Vietnamese (Tiếng Việt)</SelectItem>
                      <SelectItem value="id">Indonesian (Bahasa Indonesia)</SelectItem>
                      <SelectItem value="ms">Malay (Bahasa Melayu)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    The AI will respond in this language by default when the visitor's language is ambiguous (e.g., single words, symbols, or short greetings).
                    Once the visitor writes a substantial message in another language, the AI will switch to match them.
                  </p>
                </div>

                {/* Appointment Scheduling */}
                <div className="space-y-4 pt-4 border-t">
                  <div className="flex items-center justify-between">
                    <div className="space-y-1">
                      <Label htmlFor="appointment_scheduling" className="flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        Appointment Scheduling
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Allow the AI to schedule appointments by sharing your calendar booking link within the chat.
                      </p>
                    </div>
                    <Switch
                      id="appointment_scheduling"
                      checked={config.appointment_scheduling_enabled || false}
                      onCheckedChange={(checked) => setConfig({ ...config, appointment_scheduling_enabled: checked })}
                    />
                  </div>
                  {config.appointment_scheduling_enabled && (
                    <div className="space-y-2">
                      <Label htmlFor="appointment_calendar_link">Calendar Booking Link</Label>
                      <Input
                        id="appointment_calendar_link"
                        type="url"
                        placeholder="https://calendly.com/your-name or https://meetings.hubspot.com/your-name"
                        value={config.appointment_calendar_link || ''}
                        onChange={(e) => setConfig({ ...config, appointment_calendar_link: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">
                        Enter your Calendly, HubSpot Meetings, Cal.com, or any other calendar booking URL. The AI will share this link when visitors want to schedule a call or meeting.
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Contact Settings */}
          <TabsContent value="contact">
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Contact Settings</CardTitle>
                  <CardDescription>Configure customer support and contact options</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="admin_email">Admin Email (Optional)</Label>
                    <Input
                      id="admin_email"
                      type="email"
                      placeholder="admin@example.com"
                      value={config.admin_email || ''}
                      onChange={(e) => setConfig({ ...config, admin_email: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Email address for notifications and customer inquiries
                    </p>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="support_online">Live Support Status</Label>
                      <p className="text-sm text-muted-foreground">
                        Set support agents as online or offline
                      </p>
                    </div>
                    <Switch
                      id="support_online"
                      checked={config.support_online !== false}
                      onCheckedChange={(checked) => setConfig({ ...config, support_online: checked })}
                    />
                  </div>

                   <div className="space-y-2">
                    <Label htmlFor="support_hours">Support Hours</Label>
                    <Input
                      id="support_hours"
                      placeholder="e.g., Mon–Fri 09:00–17:00"
                      value={config.support_hours || ''}
                      onChange={(e) => setConfig({ ...config, support_hours: e.target.value || null })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Free-text hours, used only when no structured schedule is set below. Leave empty to not mention hours.
                    </p>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="human_handoff_enabled">Human handoff enabled</Label>
                      <p className="text-xs text-muted-foreground">
                        When off, visitors are never offered a live chat employee; they can still send a message to support.
                      </p>
                    </div>
                    <Switch
                      id="human_handoff_enabled"
                      checked={config.human_handoff_enabled !== false}
                      onCheckedChange={(checked) => setConfig({ ...config, human_handoff_enabled: checked })}
                    />
                  </div>

                  <SupportScheduleEditor
                    timezone={config.support_timezone ?? null}
                    schedule={config.support_schedule ?? null}
                    scheduleLabel={config.schedule_label ?? null}
                    onChange={({ timezone, schedule, scheduleLabel }) =>
                      setConfig({ ...config, support_timezone: timezone, support_schedule: schedule, schedule_label: scheduleLabel })}
                  />

                  <div className="space-y-2">
                    <Label htmlFor="support_inactivity_timeout">Inactivity Timeout (seconds)</Label>
                    <Input
                      id="support_inactivity_timeout"
                      type="number"
                      min="30"
                      max="300"
                      placeholder="60"
                      value={config.support_inactivity_timeout || 60}
                      onChange={(e) => setConfig({ ...config, support_inactivity_timeout: parseInt(e.target.value) || 60 })}
                    />
                    <p className="text-xs text-muted-foreground">
                      How long (in seconds) before AI sends a reminder that an agent will respond. Default is 60 seconds.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="reminder_cooldown_minutes">Reminder Cooldown (minutes)</Label>
                    <Input
                      id="reminder_cooldown_minutes"
                      type="number"
                      min="1"
                      max="60"
                      placeholder="5"
                      value={config.reminder_cooldown_minutes || 5}
                      onChange={(e) => setConfig({ ...config, reminder_cooldown_minutes: parseInt(e.target.value) || 5 })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Minimum time between "agent is assisting you" reminder messages. Default is 5 minutes.
                    </p>
                  </div>
                </CardContent>
              </Card>

              {/* Email Notification Settings */}
              <Card>
                <CardHeader>
                  <CardTitle>Email Notifications</CardTitle>
                  <CardDescription>Configure when and how you receive email notifications for this widget</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label>Email Notifications</Label>
                      <p className="text-sm text-muted-foreground">
                        Enable email notifications for support activity
                      </p>
                    </div>
                    <Switch
                      checked={config.email_notifications_enabled !== false}
                      onCheckedChange={(checked) => setConfig({ ...config, email_notifications_enabled: checked })}
                    />
                  </div>

                  {config.email_notifications_enabled !== false && (
                    <>
                      <div className="flex items-center justify-between pl-4 border-l-2 border-muted">
                        <div className="space-y-0.5">
                          <Label>Daily Recap Email</Label>
                          <p className="text-sm text-muted-foreground">
                            Receive a daily summary of all conversations at the scheduled time
                          </p>
                        </div>
                        <Switch
                          checked={config.email_daily_recap !== false}
                          onCheckedChange={(checked) => setConfig({ ...config, email_daily_recap: checked })}
                        />
                      </div>

                      {config.email_daily_recap !== false && (
                        <div className="flex items-center gap-4 pl-8">
                          <div className="space-y-1">
                            <Label className="text-xs">Send at</Label>
                            <Select
                              value={String(config.daily_recap_hour || 18)}
                              onValueChange={(value) => setConfig({ ...config, daily_recap_hour: parseInt(value) })}
                            >
                              <SelectTrigger className="w-24">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Array.from({ length: 24 }, (_, i) => (
                                  <SelectItem key={i} value={String(i)}>
                                    {i.toString().padStart(2, '0')}:00
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs text-muted-foreground">
                              Using widget timezone ({config.timezone || 'Europe/Amsterdam'})
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between pl-4 border-l-2 border-muted">
                        <div className="space-y-0.5">
                          <Label>Human Support Requests</Label>
                          <p className="text-sm text-muted-foreground">
                            Receive immediate email when someone requests human support (urgent)
                          </p>
                        </div>
                        <Switch
                          checked={config.email_human_support_requests !== false}
                          onCheckedChange={(checked) => setConfig({ ...config, email_human_support_requests: checked })}
                        />
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

            </div>
          </TabsContent>

           {/* Knowledge Sources */}
          <TabsContent value="knowledge">
            <Card>
              <CardHeader>
                <CardTitle>Knowledge Sources</CardTitle>
                <CardDescription>Connect and manage knowledge sources for your AI assistant</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">


                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <Label htmlFor="knowledge_website" className="flex items-center gap-2">
                          <Globe className="w-4 h-4" />
                          Knowledge Source Website
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Enter a website URL to crawl and import content from all its pages
                        </p>
                      </div>
                      {config.knowledge_source_website && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleSyncWebsite}
                          disabled={websiteSyncing}
                        >
                          {websiteSyncing ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Crawling...
                            </>
                          ) : (
                            <>
                              <RefreshCw className="w-4 h-4 mr-2" />
                              Sync Website
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                    <Input
                      id="knowledge_website"
                      type="url"
                      placeholder="https://example.com"
                      value={config.knowledge_source_website || ''}
                      onChange={(e) =>
                        setConfig({ ...config, knowledge_source_website: e.target.value })
                      }
                    />

                    <div className="space-y-2 pt-2">
                      <Label htmlFor="crawl_exclude_paths" className="flex items-center gap-2">
                        <Ban className="w-4 h-4" />
                        Exclude URL paths from crawl
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        One path or substring per line. Any URL whose path contains a match (case-insensitive) is skipped on the next crawl. Useful for hiding generic pages like login or password reset forms that confuse the AI.
                      </p>
                      <Textarea
                        id="crawl_exclude_paths"
                        placeholder={"/auth/login\n/auth/forgot-password\n/cart"}
                        rows={4}
                        value={(config.crawl_exclude_paths || []).join('\n')}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            crawl_exclude_paths: e.target.value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                    </div>
                    
                    {config.website_last_synced_at && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Clock className="w-4 h-4" />
                        Last synced: {new Date(config.website_last_synced_at).toLocaleString()}
                      </div>
                    )}
                    
                    {websiteSyncStatus && (
                      <p className={`text-sm ${websiteSyncStatus.type === 'success' ? 'text-green-600' : 'text-destructive'}`}>
                        {websiteSyncStatus.message}
                      </p>
                    )}

                    {/* Scraped Pages List */}
                    {websiteScrapedPages.length > 0 && (
                      <Collapsible defaultOpen={false} className="mt-4 pt-4 border-t">
                        <div className="flex items-center justify-between">
                          <CollapsibleTrigger className="flex items-center gap-2 group cursor-pointer py-1">
                            <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                            <Label className="text-sm font-medium cursor-pointer">Scraped Pages ({websiteScrapedPages.length})</Label>
                          </CollapsibleTrigger>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              if (confirm(`Remove all ${websiteScrapedPages.length} scraped pages? This cannot be undone.`)) {
                                handleDeleteAllScrapedPages();
                              }
                            }}
                            title="Remove all scraped pages"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                        <CollapsibleContent className="mt-3">
                          <div className="space-y-2 max-h-48 overflow-y-auto">
                            {websiteScrapedPages.map((page, index) => (
                              <div 
                                key={index} 
                                className="flex items-center gap-2 p-2 bg-muted/50 rounded-md text-sm"
                              >
                                <Globe className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                                <span className="truncate flex-1" title={page.url}>
                                  {page.title}
                                </span>
                                {page.status === 'success' ? (
                                  <CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-destructive flex-shrink-0" />
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-destructive flex-shrink-0"
                                  onClick={() => handleDeleteScrapedPage(page.url)}
                                  title="Remove this page"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    )}
                  </div>

                  <div className="border-t pt-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <div>
                          <Label className="flex items-center gap-2">
                            Google Drive Integration
                            {planFeatures.plan_type !== 'plus' && !isAdmin && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
                                <Crown className="w-3 h-3" />
                                Plus
                              </span>
                            )}
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            Connect to a Google Drive folder for document training
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 justify-end items-center">
                        {planFeatures.plan_type !== 'plus' && !isAdmin ? (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => showUpgradePrompt('google-drive')}
                          >
                            <Crown className="w-4 h-4 mr-2" />
                            Upgrade to Connect
                          </Button>
                        ) : config.google_drive_connected ? (
                          <Button
                            type="button"
                            variant="default"
                            onClick={handleConnectGoogleDrive}
                          >
                            <LinkIcon className="w-4 h-4 mr-2" />
                            Connected
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setShowDriveFolderInput(true)}
                          >
                            <LinkIcon className="w-4 h-4 mr-2" />
                            Connect
                          </Button>
                        )}
                        {(isAdmin || isOwnerOrAssigned) && config.google_drive_connected && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={handleSyncGoogleDrive}
                            disabled={driveSyncing || !config.google_drive_folder_id}
                          >
                            {driveSyncing ? (
                              <>
                                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                Syncing...
                              </>
                            ) : (
                              <>
                                <RefreshCw className="w-4 h-4 mr-2" />
                                Sync now
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>

                    {(showDriveFolderInput || config.google_drive_connected || config.google_drive_folder_id) && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="drive_folder_id">Google Drive Folder ID {!config.google_drive_connected && <span className="text-destructive">*</span>}</Label>
                          <Input
                            id="drive_folder_id"
                            placeholder="Enter folder ID from Google Drive URL"
                            value={config.google_drive_folder_id || ''}
                            onChange={(e) =>
                              setConfig({ ...config, google_drive_folder_id: e.target.value })
                            }
                          />
                          <p className="text-xs text-muted-foreground">
                            The folder ID can be found in the Google Drive URL after /folders/
                          </p>
                          {config.google_drive_connected && config.google_drive_last_synced_at && (
                            <p className="text-sm text-muted-foreground flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Last synced: {new Date(config.google_drive_last_synced_at).toLocaleString()}
                            </p>
                          )}
                        </div>
                        
                        {!config.google_drive_connected && config.google_drive_folder_id && (
                          <Button
                            type="button"
                            onClick={async () => {
                              if (!config.google_drive_folder_id) {
                                toast({
                                  title: "Folder ID Required",
                                  description: "Please enter a Google Drive folder ID to connect.",
                                  variant: "destructive",
                                });
                                return;
                              }
                              
                              // Mark as connected and trigger save
                              setConfig({ ...config, google_drive_connected: true });
                              setShowDriveFolderInput(false);
                              toast({
                                title: "Google Drive Connected",
                                description: "Your Google Drive folder has been linked. Save to apply changes.",
                              });
                            }}
                          >
                            Verify & Connect
                          </Button>
                        )}
                        
                        {config.google_drive_connected && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setConfig({
                                ...config,
                                google_drive_connected: false,
                                google_drive_folder_id: null,
                              });
                              setShowDriveFolderInput(false);
                              setDriveSyncStatus(null);
                            }}
                          >
                            Disconnect
                          </Button>
                        )}
                        
                        {driveSyncStatus && (
                          <p
                            className={`text-sm ${driveSyncStatus.type === 'success' ? 'text-green-600' : 'text-destructive'}`}
                          >
                            {driveSyncStatus.message}
                          </p>
                        )}

                        {/* Synced Files List */}
                        {config.google_drive_connected && (
                          <div className="mt-4 pt-4 border-t">
                            {syncedFiles.length > 0 ? (
                              <Collapsible defaultOpen={false}>
                                <div className="flex items-center justify-between">
                                  <CollapsibleTrigger className="flex items-center gap-2 group cursor-pointer py-1">
                                    <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                                    <Label className="text-sm font-medium cursor-pointer">Synced Files ({syncedFiles.length})</Label>
                                  </CollapsibleTrigger>
                                  <div className="flex items-center gap-2">
                                    {loadingSyncedFiles && (
                                      <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                                    )}
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                      onClick={() => {
                                        if (confirm(`Remove all ${syncedFiles.length} synced files? This cannot be undone.`)) {
                                          handleDeleteAllSyncedFiles();
                                        }
                                      }}
                                      title="Remove all synced files"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </Button>
                                  </div>
                                </div>
                                <CollapsibleContent className="mt-3">
                                  <div className="space-y-2 max-h-48 overflow-y-auto">
                                    {syncedFiles.map((file) => (
                                      <div 
                                        key={file.id} 
                                        className="flex items-center gap-2 p-2 bg-muted/50 rounded-md text-sm"
                                      >
                                        <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                                        <span className="truncate flex-1" title={file.name}>
                                          {file.name}
                                        </span>
                                        {file.status === 'synced' ? (
                                          <CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0" />
                                        ) : (
                                          <XCircle className="w-4 h-4 text-amber-500 flex-shrink-0" />
                                        )}
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-6 w-6 text-muted-foreground hover:text-destructive flex-shrink-0"
                                          onClick={() => handleDeleteSyncedFile(file.id, file.name)}
                                          title="Remove this file"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </Button>
                                      </div>
                                    ))}
                                  </div>
                                </CollapsibleContent>
                              </Collapsible>
                            ) : (
                              <>
                                <div className="flex items-center justify-between">
                                  <Label className="text-sm font-medium">Synced Files</Label>
                                  {loadingSyncedFiles && (
                                    <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                                  )}
                                </div>
                                <p className="text-sm text-muted-foreground mt-2">
                                  {loadingSyncedFiles ? 'Loading files...' : 'No files synced yet. Click "Sync now" to import documents.'}
                                </p>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                </div>
                {/* CSV Upload Section */}
                <div className="border-t pt-6 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="csv_file" className="flex items-center gap-2">
                      <Upload className="w-4 h-4" />
                      Upload CSV File
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Upload a CSV file with your product catalog, FAQs, or other knowledge data
                    </p>
                    <div className="flex gap-2">
                      <Input
                        id="csv_file"
                        type="file"
                        accept=".csv"
                        onChange={handleCsvUpload}
                        disabled={csvUploading}
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => document.getElementById('csv_file')?.click()}
                        disabled={csvUploading}
                      >
                        {csvUploading ? (
                          <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            {csvUploadProgress
                              ? `Chunk ${csvUploadProgress.current}/${csvUploadProgress.total}...`
                              : 'Uploading...'}
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 mr-2" />
                            Choose File
                          </>
                        )}
                      </Button>
                    </div>
                    {csvStats && (
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">
                          Currently loaded: <strong>{csvStats.fileName}</strong> ({csvStats.count} rows)
                        </p>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          onClick={() => {
                            if (confirm(`Remove all ${csvStats.count} CSV rows from "${csvStats.fileName}"? This cannot be undone.`)) {
                              handleClearCsvData();
                            }
                          }}
                          title="Remove CSV data"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ecommerce Product Feed */}
                <div className="border-t pt-6 space-y-4">
                  <div className="space-y-1">
                    <Label className="flex items-center gap-2">
                      <ShoppingCart className="w-4 h-4" />
                      Ecommerce Product Feed
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Import product data from an external feed URL (XML, JSON, or CSV)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="https://example.com/products-feed.xml"
                      value={config.ecommerce_feed_url || ''}
                      onChange={(e) => setConfig({ ...config, ecommerce_feed_url: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={async () => {
                        if (!config.ecommerce_feed_url?.trim()) {
                          toast({ title: "Feed URL required", variant: "destructive" });
                          return;
                        }
                        try {
                          toast({ title: "Syncing product feed…" });
                          const { data, error } = await supabase.functions.invoke('sync-ecommerce-feed', {
                            body: { widgetId: id, feedUrl: config.ecommerce_feed_url }
                          });
                          if (error) throw error;
                          toast({ title: "Feed synced", description: data?.message || "Products imported successfully" });
                          fetchCsvStats();
                        } catch (err: unknown) {
                          const msg = err instanceof Error ? err.message : 'Sync failed';
                          toast({ title: "Sync failed", description: msg, variant: "destructive" });
                        }
                      }}
                    >
                      <RefreshCw className="w-4 h-4 mr-1" />
                      Sync Now
                    </Button>
                  </div>
                  <div className="space-y-2">
                    <Label>Ecommerce Feed Sync Schedule</Label>
                    <Select
                      value={config.ecommerce_feed_recurrency || 'manual'}
                      onValueChange={(value) => setConfig({ ...config, ecommerce_feed_recurrency: value })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="manual">Manual</SelectItem>
                        <SelectItem value="daily">Daily</SelectItem>
                        <SelectItem value="weekly">Weekly</SelectItem>
                        <SelectItem value="monthly">Monthly</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {config.ecommerce_feed_recurrency === 'daily' && (
                    <div className="space-y-2">
                      <Label className="text-xs">Time</Label>
                      <Input
                        type="time"
                        value={config.ecommerce_feed_sync_time || '06:00'}
                        onChange={(e) => setConfig({ ...config, ecommerce_feed_sync_time: e.target.value })}
                        className="w-32"
                      />
                      <p className="text-xs text-muted-foreground">
                        Times are in your widget timezone ({config.timezone || 'Europe/Amsterdam'})
                      </p>
                    </div>
                  )}

                  {config.ecommerce_feed_recurrency === 'weekly' && (
                    <div className="flex items-end gap-4">
                      <div className="space-y-2">
                        <Label className="text-xs">Day</Label>
                        <Select
                          value={config.ecommerce_feed_sync_day || 'monday'}
                          onValueChange={(value) => setConfig({ ...config, ecommerce_feed_sync_day: value })}
                        >
                          <SelectTrigger className="w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="monday">Monday</SelectItem>
                            <SelectItem value="tuesday">Tuesday</SelectItem>
                            <SelectItem value="wednesday">Wednesday</SelectItem>
                            <SelectItem value="thursday">Thursday</SelectItem>
                            <SelectItem value="friday">Friday</SelectItem>
                            <SelectItem value="saturday">Saturday</SelectItem>
                            <SelectItem value="sunday">Sunday</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-xs">Time</Label>
                        <Input
                          type="time"
                          value={config.ecommerce_feed_sync_time || '06:00'}
                          onChange={(e) => setConfig({ ...config, ecommerce_feed_sync_time: e.target.value })}
                          className="w-32"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground pb-2">
                        ({config.timezone || 'Europe/Amsterdam'})
                      </p>
                    </div>
                  )}

                  {config.ecommerce_feed_recurrency === 'monthly' && (
                    <div className="flex items-end gap-4">
                      <div className="space-y-2">
                        <Label className="text-xs">Day of month</Label>
                        <Select
                          value={config.ecommerce_feed_sync_day || '1'}
                          onValueChange={(value) => setConfig({ ...config, ecommerce_feed_sync_day: value })}
                        >
                          <SelectTrigger className="w-24">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: 28 }, (_, i) => (
                              <SelectItem key={i + 1} value={String(i + 1)}>
                                {i + 1}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label className="text-xs">Time</Label>
                        <Input
                          type="time"
                          value={config.ecommerce_feed_sync_time || '06:00'}
                          onChange={(e) => setConfig({ ...config, ecommerce_feed_sync_time: e.target.value })}
                          className="w-32"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground pb-2">
                        ({config.timezone || 'Europe/Amsterdam'})
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Custom AI Configuration */}
          <TabsContent value="custom-ai">
            <Card>
              <CardHeader>
                <CardTitle>Custom AI Model</CardTitle>
                <CardDescription>Use your own LLM provider and API key</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex items-center justify-between p-4 bg-muted rounded-lg">
                  <div className="space-y-0.5">
                    <Label htmlFor="use_custom_ai">Use Custom AI Model</Label>
                    <p className="text-sm text-muted-foreground">
                      Enable to use your own AI provider instead of the default
                    </p>
                  </div>
                  <Switch
                    id="use_custom_ai"
                    checked={config.use_custom_ai}
                    onCheckedChange={(checked) => setConfig({ 
                      ...config, 
                      use_custom_ai: checked,
                      // Set default provider when enabling custom AI if not already set
                      custom_ai_provider: checked && !config.custom_ai_provider ? 'openai' : config.custom_ai_provider
                    })}
                  />
                </div>

                {config.use_custom_ai && (
                  <>
                    {/* Warning when provider is not selected */}
                    {!config.custom_ai_provider?.trim() && (
                      <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-destructive flex-shrink-0" />
                        <p className="text-sm text-destructive">
                          Please select an AI provider to use Custom AI.
                        </p>
                      </div>
                    )}
                    
                    <div className="space-y-2">
                      <Label htmlFor="custom_ai_provider">AI Provider</Label>
                      <Select
                        value={config.custom_ai_provider || ''}
                        onValueChange={(value) => setConfig({ ...config, custom_ai_provider: value })}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select provider" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="openai">OpenAI (ChatGPT)</SelectItem>
                          <SelectItem value="anthropic">Anthropic (Claude)</SelectItem>
                          <SelectItem value="google">Google (Gemini)</SelectItem>
                          <SelectItem value="azure">Azure OpenAI</SelectItem>
                          <SelectItem value="openrouter">OpenRouter</SelectItem>
                          <SelectItem value="groq">Groq</SelectItem>
                          <SelectItem value="together">Together AI</SelectItem>
                          <SelectItem value="mistral">Mistral AI</SelectItem>
                          <SelectItem value="perplexity">Perplexity</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">
                        Choose your AI provider
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="custom_ai_model">Model Name</Label>
                      <Input
                        id="custom_ai_model"
                        placeholder={
                          config.custom_ai_provider === 'openai' ? 'e.g., gpt-4o, gpt-4-turbo, gpt-3.5-turbo' :
                          config.custom_ai_provider === 'anthropic' ? 'e.g., claude-3-5-sonnet-20241022, claude-3-opus-20240229' :
                          config.custom_ai_provider === 'google' ? 'e.g., gemini-1.5-pro, gemini-1.5-flash' :
                          config.custom_ai_provider === 'groq' ? 'e.g., llama-3.1-70b-versatile, mixtral-8x7b-32768' :
                          config.custom_ai_provider === 'mistral' ? 'e.g., mistral-large-latest, mistral-medium' :
                          'Enter model identifier'
                        }
                        value={config.custom_ai_model || ''}
                        onChange={(e) => setConfig({ ...config, custom_ai_model: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">
                        Specify the exact model identifier from your provider
                      </p>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="custom_ai_api_key">API Key</Label>
                      
                      {/* Existing API Key Indicator */}
                      {hasExistingApiKey && !config.custom_ai_api_key?.trim() && (
                        <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-lg flex items-center gap-2">
                          <CheckCircle className="h-4 w-4 text-green-600 flex-shrink-0" />
                          <div className="flex-1">
                            <p className="text-sm text-green-700 dark:text-green-400">
                              API key configured ({config.custom_ai_provider?.toUpperCase() || 'Custom AI'})
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Enter a new key below to replace the existing one.
                            </p>
                          </div>
                        </div>
                      )}
                      
                      <div className="flex gap-2">
                        <Input
                          id="custom_ai_api_key"
                          type="password"
                          placeholder={hasExistingApiKey && config.custom_ai_api_key !== MASKED_API_KEY_PLACEHOLDER 
                            ? "Enter new API key to replace existing" 
                            : !hasExistingApiKey 
                              ? "Enter your API key" 
                              : undefined
                          }
                          value={config.custom_ai_api_key || ''}
                          onFocus={(e) => {
                            // Clear masked placeholder when user focuses to enter new key
                            if (config.custom_ai_api_key === MASKED_API_KEY_PLACEHOLDER) {
                              setConfig({ ...config, custom_ai_api_key: '' });
                            }
                          }}
                          onChange={(e) => {
                            const value = e.target.value;
                            setConfig({ ...config, custom_ai_api_key: value });
                            setHasEnteredApiKey(!!value.trim() && value !== MASKED_API_KEY_PLACEHOLDER);
                            setApiKeyValidation(null); // Reset validation when key changes
                          }}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={validateApiKey}
                          disabled={
                            validatingApiKey ||
                            !(config.custom_ai_api_key?.trim()?.length ?? 0) ||
                            !config.custom_ai_provider?.trim()
                          }
                        >
                          {validatingApiKey ? (
                            <>
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              Testing...
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-4 w-4 mr-2" />
                              Validate
                            </>
                          )}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Your API key is encrypted and stored securely. Click "Validate" to test the connection before saving.
                      </p>
                    </div>

                    {/* Validation Result Display */}
                    {apiKeyValidation && (
                      <div className={`p-4 rounded-lg flex items-start gap-3 ${
                        apiKeyValidation.valid 
                          ? apiKeyValidation.warning 
                            ? 'bg-amber-500/10 border border-amber-500/20' 
                            : 'bg-green-500/10 border border-green-500/20'
                          : 'bg-destructive/10 border border-destructive/20'
                      }`}>
                        {apiKeyValidation.valid ? (
                          apiKeyValidation.warning ? (
                            <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
                          ) : (
                            <ShieldCheck className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
                          )
                        ) : (
                          <XCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
                        )}
                        <div>
                          <p className={`text-sm font-medium ${
                            apiKeyValidation.valid 
                              ? apiKeyValidation.warning 
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-green-700 dark:text-green-400'
                              : 'text-destructive'
                          }`}>
                            {apiKeyValidation.valid ? (apiKeyValidation.warning ? 'Validated with Warning' : 'API Key Validated') : 'Validation Failed'}
                          </p>
                          <p className="text-sm text-muted-foreground mt-1">
                            {apiKeyValidation.message}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg space-y-2">
                      <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
                        Getting your API Key
                      </p>
                      <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                        {config.custom_ai_provider === 'openai' && (
                          <li>Get your key at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">platform.openai.com/api-keys</a></li>
                        )}
                        {config.custom_ai_provider === 'anthropic' && (
                          <li>Get your key at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">console.anthropic.com</a></li>
                        )}
                        {config.custom_ai_provider === 'google' && (
                          <li>Get your key at <a href="https://makersuite.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="text-primary underline">Google AI Studio</a></li>
                        )}
                        {config.custom_ai_provider === 'groq' && (
                          <li>Get your key at <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">console.groq.com</a></li>
                        )}
                        {config.custom_ai_provider === 'mistral' && (
                          <li>Get your key at <a href="https://console.mistral.ai/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">console.mistral.ai</a></li>
                        )}
                        {config.custom_ai_provider === 'openrouter' && (
                          <li>Get your key at <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">openrouter.ai/keys</a></li>
                        )}
                        {config.custom_ai_provider === 'together' && (
                          <li>Get your key at <a href="https://api.together.xyz/settings/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary underline">together.xyz settings</a></li>
                        )}
                        {config.custom_ai_provider === 'perplexity' && (
                          <li>Get your key at <a href="https://www.perplexity.ai/settings/api" target="_blank" rel="noopener noreferrer" className="text-primary underline">perplexity.ai/settings</a></li>
                        )}
                        {config.custom_ai_provider === 'azure' && (
                          <li>Get your key from your Azure OpenAI resource in the Azure portal</li>
                        )}
                      </ul>
                    </div>

                    {(config.custom_ai_api_key?.trim()?.length ?? 0) > 0 && !apiKeyValidation && (
                      <div className="p-4 bg-muted/50 border border-border rounded-lg flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">
                          API key entered. Click "Validate" to test the connection before saving.
                        </p>
                      </div>
                    )}

                    {(config.custom_ai_api_key?.trim()?.length ?? 0) > 0 && apiKeyValidation?.valid && (
                      <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-lg flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-600" />
                        <p className="text-sm text-green-700 dark:text-green-400">
                          Your widget will use {config.custom_ai_provider?.toUpperCase()} {config.custom_ai_model || 'default model'}.
                        </p>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Admin Access Control */}
          {isAdmin && (
            <TabsContent value="admin">
              <Card>
                <CardHeader>
                  <CardTitle>Access Control</CardTitle>
                  <CardDescription>Assign widget administrators and manage access</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-4">
                    <div>
                      <Label className="text-base font-semibold">Current Administrator</Label>
                      <p className="text-sm text-muted-foreground mb-4">
                        Assign this widget to a specific user who can manage its settings
                      </p>
                    </div>

                    {ownerEmail ? (
                      <div className="flex items-center justify-between p-4 border rounded-lg bg-muted">
                        <div>
                          <p className="font-medium">{ownerEmail}</p>
                          <p className="text-xs text-muted-foreground">Administrator</p>
                        </div>
                        <Button variant="outline" onClick={handleUnassignUser}>
                          Unassign
                        </Button>
                      </div>
                    ) : (
                      <div className="p-4 border border-dashed rounded-lg text-center">
                        <p className="text-sm text-muted-foreground mb-4">
                          No administrator assigned. This widget is accessible to all super admins.
                        </p>
                        <Dialog open={showCreateUserDialog} onOpenChange={setShowCreateUserDialog}>
                          <DialogTrigger asChild>
                            <Button>
                              <UserPlus className="w-4 h-4 mr-2" />
                              Create & Assign Administrator
                            </Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogHeader>
                              <DialogTitle>Create Widget Administrator</DialogTitle>
                              <DialogDescription>
                                Create a new user account and assign them as administrator for this widget
                              </DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4 py-4">
                              <div className="space-y-2">
                                <Label htmlFor="new_user_email">Email</Label>
                                <Input
                                  id="new_user_email"
                                  type="email"
                                  placeholder="admin@example.com"
                                  value={newUserEmail}
                                  onChange={(e) => setNewUserEmail(e.target.value)}
                                />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor="new_user_password">Password</Label>
                                <Input
                                  id="new_user_password"
                                  type="password"
                                  placeholder="Enter a secure password"
                                  value={newUserPassword}
                                  onChange={(e) => setNewUserPassword(e.target.value)}
                                />
                                <p className="text-xs text-muted-foreground">
                                  The administrator can change their password after first login
                                </p>
                              </div>
                              <div className="flex justify-end gap-2 pt-4">
                                <Button
                                  variant="outline"
                                  onClick={() => {
                                    setShowCreateUserDialog(false);
                                    setNewUserEmail("");
                                    setNewUserPassword("");
                                  }}
                                  disabled={creatingUser}
                                >
                                  Cancel
                                </Button>
                                <Button onClick={handleCreateUser} disabled={creatingUser}>
                                  {creatingUser ? (
                                    <>
                                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                      Creating...
                                    </>
                                  ) : (
                                    'Create User'
                                  )}
                                </Button>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg space-y-2">
                    <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
                      Access Control Information:
                    </p>
                    <ul className="text-xs text-blue-600 dark:text-blue-300 space-y-1 ml-4">
                      <li>• Super administrators can see and manage all widgets</li>
                      <li>• Widget administrators can only access their assigned widget</li>
                      <li>• Widget administrators will be redirected directly to their widget settings</li>
                      <li>• Only one administrator can be assigned per widget</li>
                    </ul>
                  </div>
                </CardContent>
              </Card>

              {/* Support Team Section */}
              <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
                <SupportAgentManager widgetId={id || ''} widgetDomain={config?.domain || config?.widget_title || undefined} />
              </Suspense>

              {/* Permissions Matrix Section */}
              <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
                <WidgetPermissionsMatrix widgetId={id || ''} />
              </Suspense>
            </TabsContent>
          )}

          {/* Integration Instructions Tab */}
          <TabsContent value="integration">
            <div className="space-y-8">
              <Card>
                <CardHeader>
                  <CardTitle>Quick Start</CardTitle>
                  <CardDescription>Add the chat widget to your website in seconds</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Add this code snippet to your website's HTML, just before the closing <code className="bg-muted px-1 rounded">&lt;/body&gt;</code> tag:
                  </p>
                  <pre className="bg-muted p-4 rounded-lg overflow-x-auto text-sm">
{`<script src="https://zerohassle.ai/chat-widget-loader.js" async></script>`}
                  </pre>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Platform Integration Examples</CardTitle>
                  <CardDescription>How to integrate with popular platforms</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Collapsible defaultOpen={false} className="border rounded-lg">
                    <CollapsibleTrigger className="flex items-center justify-between w-full p-3 hover:bg-muted/50 transition-colors rounded-lg group">
                      <h4 className="font-semibold text-sm">WordPress</h4>
                      <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-3 pb-3">
                        <p className="text-sm text-muted-foreground mb-2">
                          Add to your theme's footer.php or use a plugin like "Insert Headers and Footers"
                        </p>
                        <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`<!-- In footer.php before </body> -->
<script src="https://zerohassle.ai/chat-widget-loader.js" async></script>`}
                        </pre>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>

                  <Collapsible defaultOpen={false} className="border rounded-lg">
                    <CollapsibleTrigger className="flex items-center justify-between w-full p-3 hover:bg-muted/50 transition-colors rounded-lg group">
                      <h4 className="font-semibold text-sm">React / Next.js</h4>
                      <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-3 pb-3">
                        <p className="text-sm text-muted-foreground mb-2">
                          Add to your _app.js or layout component using useEffect
                        </p>
                        <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`useEffect(() => {
  const script = document.createElement('script');
  script.src = 'https://zerohassle.ai/chat-widget-loader.js';
  script.async = true;
  document.body.appendChild(script);
}, []);`}
                        </pre>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>

                  <Collapsible defaultOpen={false} className="border rounded-lg">
                    <CollapsibleTrigger className="flex items-center justify-between w-full p-3 hover:bg-muted/50 transition-colors rounded-lg group">
                      <h4 className="font-semibold text-sm">Shopify</h4>
                      <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-3 pb-3">
                        <p className="text-sm text-muted-foreground mb-2">
                          Add to theme.liquid before the closing &lt;/body&gt; tag
                        </p>
                        <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`<!-- In theme.liquid -->
<script src="https://zerohassle.ai/chat-widget-loader.js" async></script>`}
                        </pre>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>

                  <Collapsible defaultOpen={false} className="border rounded-lg">
                    <CollapsibleTrigger className="flex items-center justify-between w-full p-3 hover:bg-muted/50 transition-colors rounded-lg group">
                      <h4 className="font-semibold text-sm">Magento 2 (CMS Static Block + Layout Update)</h4>
                      <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="px-3 pb-3">
                        <p className="text-sm text-muted-foreground mb-2">
                          The recommended approach uses a <strong>CMS Static Block</strong> combined with a <strong>Widget Layout Update</strong> to display the AI chat on all pages without editing theme files.
                        </p>
                        <div className="space-y-3">
                          <div>
                            <p className="text-sm font-medium mb-1">Step 1: Create a CMS Static Block</p>
                            <p className="text-xs text-muted-foreground mb-1">
                              Go to <strong>Content → Blocks → Add New Block</strong>. Set the identifier to <code className="bg-muted px-1 rounded">zerohassle_chat_widget</code>, switch the editor to HTML/Source mode, and paste:
                            </p>
                            <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`<script src="https://zerohassle.ai/chat-widget-loader.js" async></script>`}
                            </pre>
                          </div>
                          <div>
                            <p className="text-sm font-medium mb-1">Step 2: Create a Widget with Layout Update (All Pages)</p>
                            <p className="text-xs text-muted-foreground mb-1">
                              Go to <strong>Content → Widgets → Add Widget</strong> (Type: CMS Static Block). Under <strong>Layout Updates</strong>, set <strong>Display On = All Pages</strong> and <strong>Container = Before Body End</strong>. Under <strong>Widget Options</strong>, select the block you created above.
                            </p>
                          </div>
                          <div className="my-3">
                            <img src="/images/magento2-layout-update.png" alt="Magento 2 Widget Layout Update — Display On All Pages" className="rounded border border-border w-full max-w-xl" loading="lazy" />
                            <p className="text-xs text-muted-foreground mt-1">Magento 2 Widget Layout Update configuration — select "All Pages" under Display On</p>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            💡 <strong>Tip:</strong> The "Before Body End" container ensures optimal loading performance. Flush your Magento cache after saving for changes to take effect.
                          </p>
                        </div>
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Features</CardTitle>
                  <CardDescription>What you get with ZeroHassle Chat Widget</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">AI-powered responses using your knowledge base</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">Conversation history and context retention</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">Email summaries to your team</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">Fully responsive and mobile-friendly</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">Customizable colors and positioning</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <div className="h-2 w-2 rounded-full bg-primary mt-2" />
                      <span className="text-sm">Request human support escalation</span>
                    </li>
                  </ul>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Browser Support</CardTitle>
                  <CardDescription>Compatible with all modern browsers</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                    <div className="text-center">
                      <div className="font-semibold">Chrome</div>
                      <div className="text-muted-foreground">Latest</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold">Firefox</div>
                      <div className="text-muted-foreground">Latest</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold">Safari</div>
                      <div className="text-muted-foreground">Latest</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold">Edge</div>
                      <div className="text-muted-foreground">Latest</div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>


        </Tabs>
      </div>


      {/* New PlanChangeDialog for consistent plan changes */}
      <PlanChangeDialog
        open={showPlanChangeDialog}
        onOpenChange={setShowPlanChangeDialog}
        currentPlan={(subscription?.plan_type || 'free') as PlanType}
        targetPlan={planChangeTarget?.plan || 'free'}
        currentBillingInterval={subscriptionStatus.billing_interval === 'year' ? 'annual' : 'monthly'}
        targetBillingInterval={planChangeTarget?.billingInterval || 'monthly'}
        onConfirm={handleConfirmNewPlanChange}
        isLoading={planChangeLoading}
      />

      {/* Plan change success dialog */}
      <PlanChangeSuccessDialog
        open={showPlanChangeSuccess}
        onClose={() => setShowPlanChangeSuccess(false)}
        previousPlan={planChangeResult?.previousPlan || 'free'}
        newPlan={planChangeResult?.newPlan || 'free'}
        changeType={planChangeResult?.changeType || 'upgrade'}
      />

      <UpgradePrompt
        isOpen={upgradeOpen}
        onClose={closeUpgradePrompt}
        feature={upgradeFeature}
        currentPlan={planFeatures.plan_type as 'free' | 'trial' | 'pro' | 'plus'}
      />

      {/* Product Tour for new widget setup */}
      <ProductTour
        isOpen={showProductTour}
        onClose={() => setShowProductTour(false)}
        onTabChange={setActiveTab}
        widgetTitle={config?.widget_title || config?.domain}
      />
    </div>
    </>
  );
}
