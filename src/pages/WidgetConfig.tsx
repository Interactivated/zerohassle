import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Plus, Trash2, Shield, Edit, Code, Menu, MessageSquare } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSubscription } from "@/hooks/useSubscription";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { UpgradePrompt, useUpgradePrompt } from "@/components/UpgradePrompt";
import { STRIPE_PRICE_IDS, PLAN_PRICING, PLAN_FEATURES } from "@/lib/pricing";

interface WidgetConfig {
  id: string;
  domain: string;
  primary_color: string;
  position: string;
  greeting: string | null;
  auto_open: boolean;
  open_delay: number;
  enabled: boolean;
  widget_title: string | null;
}

interface IpWhitelist {
  id: string;
  ip_address: string;
  description: string | null;
  enabled: boolean;
}

interface Subscription {
  id: string;
  plan_type: string;
  status: string;
  widget_limit: number;
  current_period_end: string | null;
  created_at: string;
}

export default function WidgetConfig() {
  const navigate = useNavigate();
  const [configs, setConfigs] = useState<WidgetConfig[]>([]);
  const [ipWhitelist, setIpWhitelist] = useState<IpWhitelist[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingIp, setEditingIp] = useState<IpWhitelist | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState(false);
  const { createCheckoutSession, openCustomerPortal } = useSubscription();
  const { isOpen: upgradeOpen, feature: upgradeFeature, showUpgradePrompt, closeUpgradePrompt } = useUpgradePrompt();

  useEffect(() => {
    // No longer need session check - ProtectedRoute handles it
    const init = async () => {
      try {
        // Load core data in parallel to avoid blocking UI
        await Promise.all([
          fetchRoles().catch((e) => console.error('fetchRoles error:', e)),
          fetchConfigs().catch((e) => console.error('fetchConfigs error:', e)),
          fetchSubscription().catch((e) => console.error('fetchSubscription error:', e)),
        ]);

        // Fetch IP whitelist only if user is admin (detected after roles load)
        try {
          const { data: rolesData } = await supabase.from('user_roles').select('role');
          const roles = (rolesData || []).map(r => r.role);
          if (roles.includes('admin')) {
            await fetchIpWhitelist();
          }
        } catch (e) {
          console.error('fetchIpWhitelist gated check error:', e);
        }
      } catch (error) {
        console.error('Error initializing:', error);
      } finally {
        setLoading(false);
      }
    };

    init();
  }, []);

  // Auto-redirect single-widget users to their widget edit page
  useEffect(() => {
    if (!loading && !isAdmin && configs.length === 1) {
      navigate(`/widget-config/${configs[0].id}`);
    }
  }, [loading, isAdmin, configs, navigate]);

  const fetchConfigs = async () => {
    try {
      const { data, error } = await supabase
        .from('widget_configurations')
        .select('id, domain, primary_color, position, greeting, auto_open, open_delay, enabled, widget_title')
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      // RLS policies now properly restrict access to only owned widgets
      setConfigs(data || []);
    } catch (error) {
      console.error('Error fetching configs:', error);
      toast({
        title: "Error",
        description: "Failed to load widget configurations",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchIpWhitelist = async () => {
    try {
      const { data, error } = await supabase
        .from('ip_whitelist')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setIpWhitelist(data || []);
    } catch (error) {
      console.error('Error fetching IP whitelist:', error);
      toast({
        title: "Error",
        description: "Failed to load IP whitelist",
        variant: "destructive",
      });
    }
  };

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
    } catch (e) {
      setIsAdmin(false);
    }
  };

  const fetchSubscription = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // First, trigger a check-subscription call to update from Stripe
      await supabase.functions.invoke('check-subscription');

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
    } catch (e) {
      console.error('Error in fetchSubscription:', e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this configuration?')) return;

    try {
      const { error } = await supabase
        .from('widget_configurations')
        .delete()
        .eq('id', id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Configuration deleted successfully",
      });

      fetchConfigs();
    } catch (error) {
      console.error('Error deleting config:', error);
      toast({
        title: "Error",
        description: "Failed to delete configuration",
        variant: "destructive",
      });
    }
  };

  const handleAddNew = async () => {
    // Check widget limit for non-admins
    if (!isAdmin && subscription) {
      if (configs.length >= subscription.widget_limit) {
        showUpgradePrompt('widgets');
        return;
      }
    }

    try {
      const { data, error } = await supabase
        .from('widget_configurations')
        .insert({
          domain: 'new-domain.com',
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

      // Navigate to the edit page for the new widget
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

  const handleUpgradeToPremium = async (priceId: string) => {
    await createCheckoutSession(priceId);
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
  const handleSaveIp = async () => {
    if (!editingIp) return;

    try {
      if (editingIp.id.startsWith('new-')) {
        const { error } = await supabase
          .from('ip_whitelist')
          .insert({
            ip_address: editingIp.ip_address,
            description: editingIp.description,
            enabled: editingIp.enabled,
          });

        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('ip_whitelist')
          .update({
            ip_address: editingIp.ip_address,
            description: editingIp.description,
            enabled: editingIp.enabled,
          })
          .eq('id', editingIp.id);

        if (error) throw error;
      }

      toast({
        title: "Success",
        description: "IP whitelist entry saved successfully",
      });

      setEditingIp(null);
      fetchIpWhitelist();
    } catch (error) {
      console.error('Error saving IP:', error);
      toast({
        title: "Error",
        description: "Failed to save IP whitelist entry",
        variant: "destructive",
      });
    }
  };

  const handleDeleteIp = async (id: string) => {
    if (!confirm('Are you sure you want to remove this IP/domain from the whitelist?')) return;

    try {
      const { error } = await supabase
        .from('ip_whitelist')
        .delete()
        .eq('id', id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "IP whitelist entry deleted successfully",
      });

      fetchIpWhitelist();
    } catch (error) {
      console.error('Error deleting IP:', error);
      toast({
        title: "Error",
        description: "Failed to delete IP whitelist entry",
        variant: "destructive",
      });
    }
  };

  const handleAddNewIp = () => {
    setEditingIp({
      id: `new-${Date.now()}`,
      ip_address: '',
      description: '',
      enabled: true,
    });
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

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
        title="Widget Management - ZeroHassle AI"
        description="Manage your chat widget configurations, integrations, and access control."
        noIndex={true}
      />
      <div className="container max-w-6xl py-4 px-4 sm:py-8">
      <div className="mb-6 sm:mb-8">
        <div className="flex justify-between items-start gap-4 mb-4">
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <h1 className="text-2xl sm:text-3xl font-bold">Widget Management</h1>
              {subscription?.plan_type === 'pro' && (
                <span className="glass px-3 py-1 rounded-full text-sm font-semibold text-gradient">
                  Premium
                </span>
              )}
            </div>
            <p className="text-muted-foreground mt-2 text-sm sm:text-base">
              Manage chat widget settings and access control
            </p>
          </div>
          
{/* Desktop Admin Links */}
{isAdmin && (
  <Button variant="outline" onClick={() => navigate('/admin/chat-logs')} className="hidden sm:block mr-2">
    Chat Logs
  </Button>
)}
<Button variant="outline" onClick={handleLogout} className="hidden sm:block">
  Logout
</Button>
          
          {/* Mobile Menu */}
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild className="sm:hidden">
              <Button variant="outline" size="icon">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[280px]">
              <div className="mb-6">
                <h2 className="text-lg font-bold">ZeroHassle</h2>
              </div>
<div className="flex flex-col gap-4">
  {isAdmin && (
    <Button variant="outline" onClick={() => { navigate('/admin/chat-logs'); setMobileMenuOpen(false); }} className="w-full">
      Chat Logs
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

      <Tabs defaultValue="configs" className="w-full">
        <TabsList className="mb-6 sm:mb-8 w-full flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="configs" className="flex-1 min-w-[120px]">
            <span className="hidden sm:inline">Widget Configurations</span>
            <span className="sm:hidden">Widgets</span>
          </TabsTrigger>
          <TabsTrigger value="integration" className="flex-1 min-w-[120px]">
            <Code className="w-4 h-4 sm:mr-2" />
            <span className="hidden sm:inline">Integration Instructions</span>
            <span className="sm:hidden">Integration</span>
          </TabsTrigger>
          {!isAdmin && (
            <TabsTrigger value="subscription" className="flex-1 min-w-[120px]">
              Plan
            </TabsTrigger>
          )}
          {isAdmin && (
            <TabsTrigger value="whitelist" className="flex-1 min-w-[120px]">
              <Shield className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">IP Whitelist</span>
              <span className="sm:hidden">Whitelist</span>
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="configs">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
            <div className="flex-1">
              <p className="text-sm text-muted-foreground">
                Configure widget appearance for each domain
              </p>
              {!isAdmin && subscription && (
                <p className="text-xs text-muted-foreground mt-1">
                  {configs.length} / {subscription.widget_limit} widgets used
                </p>
              )}
            </div>
            <div className="flex gap-2 w-full sm:w-auto">
              <Button onClick={handleAddNew} className="flex-1 sm:flex-initial">
                <Plus className="w-4 h-4 mr-2" />
                Add New Widget
              </Button>
            </div>
          </div>

          {configs.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center py-12">
                <MessageSquare className="w-12 h-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">No widgets yet</h3>
                <p className="text-muted-foreground text-center mb-4 max-w-md">
                  Create your first chat widget to start engaging with your website visitors using AI-powered support.
                </p>
                <Button onClick={handleAddNew}>
                  <Plus className="w-4 h-4 mr-2" />
                  Create Your First Widget
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {configs.map((config) => (
                <Card key={config.id} className="transition-all hover:shadow-md">
                  <CardHeader>
                    <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                      <div className="flex-1 min-w-0">
                        <CardTitle className="truncate">{config.widget_title || config.domain}</CardTitle>
                        <CardDescription className="text-xs sm:text-sm break-words">
                          {config.domain} • {config.enabled ? '✅ Enabled' : '❌ Disabled'}
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                        <Link to={`/widget-config/${config.id}`} className="flex-1 sm:flex-initial">
                          <Button variant="outline" size="sm" className="w-full">
                            <Edit className="w-4 h-4 mr-2" />
                            Edit
                          </Button>
                        </Link>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => navigate(`/analytics/${config.id}`)}
                          className="flex-1 sm:flex-initial"
                        >
                          Analytics
                        </Button>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => navigate(`/chat-logs?widget=${config.id}`)}
                          className="flex-1 sm:flex-initial"
                        >
                          Chat Logs
                        </Button>
                        {isAdmin && (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => handleDelete(config.id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 text-xs sm:text-sm">
                      <div className="break-words">
                        <span className="font-medium">Color:</span>{' '}
                        <span style={{ color: config.primary_color }}>
                          {config.primary_color}
                        </span>
                      </div>
                      <div className="break-words">
                        <span className="font-medium">Position:</span> {config.position}
                      </div>
                      <div>
                        <span className="font-medium">Auto-open:</span>{' '}
                        {config.auto_open ? 'Yes' : 'No'}
                      </div>
                      <div>
                        <span className="font-medium">Delay:</span> {config.open_delay}ms
                      </div>
                    </div>
                    {config.greeting && (
                      <div className="mt-3 text-xs sm:text-sm break-words">
                        <span className="font-medium">Greeting:</span> {config.greeting}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {!isAdmin && (
          <TabsContent value="subscription">
            <div className="flex justify-between items-center mb-4 sm:mb-6">
              <h2 className="text-xl sm:text-2xl font-bold">Subscription</h2>
              {subscription?.plan_type !== 'free' && (
                <div className="flex gap-2">
                  <Button variant="outline" onClick={openCustomerPortal}>Manage Subscription</Button>
                  <Button variant="destructive" onClick={openCustomerPortal}>Cancel Subscription</Button>
                </div>
              )}
            </div>

            {/* Premium Status Card */}
            {subscription?.plan_type === 'pro' && (
              <Card className="mb-6 border-primary bg-gradient-to-br from-primary/10 to-transparent">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <span className="text-2xl">⭐</span>
                    Premium Plan Active
                  </CardTitle>
                  <CardDescription>
                    You have unlimited widget creation and all premium features
                    {subscription.current_period_end && (
                      <span> • Renews on {new Date(subscription.current_period_end).toLocaleDateString()}</span>
                    )}
                  </CardDescription>
                </CardHeader>
              </Card>
            )}

            {/* Trial Countdown Alert for Free Plan */}
            {subscription?.plan_type === 'free' && subscription.created_at && (
              (() => {
                const createdAt = new Date(subscription.created_at);
                const trialEndDate = new Date(createdAt.getTime() + 30 * 24 * 60 * 60 * 1000);
                const now = new Date();
                const daysRemaining = Math.max(0, Math.ceil((trialEndDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
                const isExpiringSoon = daysRemaining <= 7;
                const isExpired = daysRemaining === 0;

                return (
                  <Card className={`mb-6 ${isExpired ? 'border-destructive' : isExpiringSoon ? 'border-orange-500' : 'border-primary'}`}>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <span className="text-2xl">{isExpired ? '⏰' : '🎁'}</span>
                        {isExpired ? 'Trial Expired' : 'Free Trial'}
                      </CardTitle>
                      <CardDescription>
                        {isExpired 
                          ? 'Your trial period has ended. Upgrade to continue using all features.'
                          : `You have ${daysRemaining} day${daysRemaining !== 1 ? 's' : ''} remaining in your free trial`
                        }
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-muted-foreground">Trial ends:</span>
                          <span className="font-semibold">{trialEndDate.toLocaleDateString()}</span>
                        </div>
                        {!isExpired && (
                          <div className="w-full bg-muted rounded-full h-2 mt-3">
                            <div 
                              className={`h-2 rounded-full transition-all ${isExpiringSoon ? 'bg-orange-500' : 'bg-primary'}`}
                              style={{ width: `${(daysRemaining / 30) * 100}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })()
            )}

            <div className="grid gap-6 md:grid-cols-2">
              {/* Current Plan Card */}
              <Card className="border-primary">
                <CardHeader>
                  <CardTitle>Current Plan</CardTitle>
                  <CardDescription>Your active subscription</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {subscription ? (
                    <>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Plan Type:</span>
                        <span className="font-semibold capitalize">{subscription.plan_type}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Status:</span>
                        <span className="font-semibold capitalize">{subscription.status}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Widget Limit:</span>
                        <span className="font-semibold">{subscription.widget_limit}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Widgets Used:</span>
                        <span className="font-semibold">{configs.length} / {subscription.widget_limit}</span>
                      </div>
                      {subscription.current_period_end && (
                        <div className="flex justify-between items-center">
                          <span className="text-sm text-muted-foreground">Renews:</span>
                          <span className="font-semibold">
                            {new Date(subscription.current_period_end).toLocaleDateString()}
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-muted-foreground">Loading subscription...</p>
                  )}
                </CardContent>
              </Card>

              {/* Plan Cards (always visible) */}
              {(() => {
                const current = subscription?.plan_type;
                const isFree = current === 'free';
                return (
                  <div className="space-y-4">
                    {/* Pro Plan */}
                    <Card className="transition-all hover:border-primary hover:shadow-lg">
                      <CardHeader>
                        <div className="flex items-center justify-between">
                          <div>
                            <CardTitle>Pro Plan</CardTitle>
                            <CardDescription>{PLAN_FEATURES.pro.description}</CardDescription>
                          </div>
                          {current === 'pro' && (
                            <div className="px-3 py-1 bg-primary/10 text-primary rounded-full text-xs font-semibold">
                              Current Plan
                            </div>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="space-y-1">
                          <div className="text-3xl font-bold">{PLAN_PRICING.pro.currency}{PLAN_PRICING.pro.monthly}<span className="text-base font-normal text-muted-foreground">/month</span></div>
                          <div className="text-sm text-muted-foreground">or {PLAN_PRICING.pro.currency}{PLAN_PRICING.pro.annual}/month annually ({PLAN_PRICING.pro.savings}% off)</div>
                        </div>
                        <ul className="space-y-2">
                          {PLAN_FEATURES.pro.features.map((feature, idx) => (
                            <li key={idx} className="flex items-center gap-2">
                              <div className="h-2 w-2 rounded-full bg-primary" />
                              <span className="text-sm">{feature}</span>
                            </li>
                          ))}
                        </ul>
                        {isFree ? (
                          <div className="flex gap-2">
                            <Button className="flex-1" onClick={() => handleUpgradeToPremium(STRIPE_PRICE_IDS.pro.monthly)}>
                              Monthly
                            </Button>
                            <Button variant="outline" className="flex-1" onClick={() => handleUpgradeToPremium(STRIPE_PRICE_IDS.pro.annual)}>
                              Annual
                            </Button>
                          </div>
                        ) : current === 'pro' ? null : (
                          <Button onClick={openCustomerPortal}>Switch to Pro in Portal</Button>
                        )}
                      </CardContent>
                    </Card>

                    {/* Plus Plan */}
                    <Card className="transition-all hover:border-primary hover:shadow-lg">
                      <CardHeader>
                        <div className="flex items-center justify-between">
                          <div>
                            <CardTitle>Plus Plan</CardTitle>
                            <CardDescription>{PLAN_FEATURES.plus.description}</CardDescription>
                          </div>
                          {current === 'plus' && (
                            <div className="px-3 py-1 bg-primary/10 text-primary rounded-full text-xs font-semibold">
                              Current Plan
                            </div>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="space-y-1">
                          <div className="text-3xl font-bold">{PLAN_PRICING.plus.currency}{PLAN_PRICING.plus.monthly}<span className="text-base font-normal text-muted-foreground">/month</span></div>
                          <div className="text-sm text-muted-foreground">or {PLAN_PRICING.plus.currency}{PLAN_PRICING.plus.annual}/month annually ({PLAN_PRICING.plus.savings}% off)</div>
                        </div>
                        <ul className="space-y-2">
                          {PLAN_FEATURES.plus.features.map((feature, idx) => (
                            <li key={idx} className="flex items-center gap-2">
                              <div className="h-2 w-2 rounded-full bg-primary" />
                              <span className="text-sm">{feature}</span>
                            </li>
                          ))}
                        </ul>
                        {isFree ? (
                          <div className="flex gap-2">
                            <Button className="flex-1" onClick={() => handleUpgradeToPremium(STRIPE_PRICE_IDS.plus.monthly)}>
                              Monthly
                            </Button>
                            <Button variant="outline" className="flex-1" onClick={() => handleUpgradeToPremium(STRIPE_PRICE_IDS.plus.annual)}>
                              Annual
                            </Button>
                          </div>
                        ) : current === 'plus' ? null : (
                          <Button onClick={openCustomerPortal}>Switch to Plus in Portal</Button>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                );
              })()}


              {/* Active Premium Card */}
              {subscription?.plan_type === 'pro' && (
                <Card className="border-primary bg-gradient-to-br from-primary/5 to-transparent">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <div>
                        <CardTitle>Pro Plan</CardTitle>
                        <CardDescription>{PLAN_PRICING.pro.currency}{PLAN_PRICING.pro.monthly}/month • Active</CardDescription>
                      </div>
                      <div className="px-3 py-1 bg-primary/10 text-primary rounded-full text-xs font-semibold">
                        Current Plan
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ul className="space-y-2">
                      {PLAN_FEATURES.pro.features.map((feature, idx) => (
                        <li key={idx} className="flex items-center gap-2">
                          <div className="h-2 w-2 rounded-full bg-primary" />
                          <span className="text-sm">{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </div>
          </TabsContent>
        )}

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
                <pre className="bg-muted p-3 sm:p-4 rounded-lg overflow-x-auto text-xs sm:text-sm">
{`<script src="https://your-domain.example/chat-widget-loader.js" async></script>`}
                </pre>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Configuration Options</CardTitle>
                <CardDescription>Customize your widget with these data attributes</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="grid gap-4">
                    <div className="border-b pb-3">
                      <h4 className="font-semibold text-sm mb-1">Required Attributes</h4>
                      <div className="space-y-2 mt-2">
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-supabase-url</code>
                          <p className="text-muted-foreground mt-1">Your Supabase project URL</p>
                        </div>
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-supabase-key</code>
                          <p className="text-muted-foreground mt-1">Your Supabase anon key</p>
                        </div>
                      </div>
                    </div>

                    <div className="border-b pb-3">
                      <h4 className="font-semibold text-sm mb-1">Optional Attributes</h4>
                      <div className="space-y-3 mt-2">
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-primary-color</code>
                          <p className="text-muted-foreground mt-1">Widget color theme (e.g., "#F58220")</p>
                        </div>
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-position</code>
                          <p className="text-muted-foreground mt-1">Position on screen: "bottom-right", "bottom-left"</p>
                        </div>
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-greeting</code>
                          <p className="text-muted-foreground mt-1">Custom greeting message</p>
                        </div>
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-auto-open</code>
                          <p className="text-muted-foreground mt-1">Auto-open on page load (true/false)</p>
                        </div>
                        <div className="text-sm">
                          <code className="bg-muted px-2 py-1 rounded">data-open-delay</code>
                          <p className="text-muted-foreground mt-1">Delay in ms before auto-opening</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Platform Integration Examples</CardTitle>
                <CardDescription>How to integrate with popular platforms</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h4 className="font-semibold mb-2">WordPress</h4>
                  <p className="text-sm text-muted-foreground mb-2">
                    Add to your theme's footer.php or use a plugin like "Insert Headers and Footers"
                  </p>
                  <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`<!-- In footer.php before </body> -->
<script src="https://your-domain.example/chat-widget-loader.js" async></script>`}
                  </pre>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">React / Next.js</h4>
                  <p className="text-sm text-muted-foreground mb-2">
                    Add to your _app.js or layout component using useEffect
                  </p>
                  <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`useEffect(() => {
  const script = document.createElement('script');
  script.src = 'https://your-domain.example/chat-widget-loader.js';
  script.async = true;
  document.body.appendChild(script);
}, []);`}
                  </pre>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">Shopify</h4>
                  <p className="text-sm text-muted-foreground mb-2">
                    Add to theme.liquid before the closing &lt;/body&gt; tag
                  </p>
                  <pre className="bg-muted p-3 rounded text-xs overflow-x-auto">
{`<!-- In theme.liquid -->
<script src="https://your-domain.example/chat-widget-loader.js" async></script>`}
                  </pre>
                </div>

                <div>
                  <h4 className="font-semibold mb-2">Magento 2 (CMS Static Block + Layout Update)</h4>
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
{`<script src="https://your-domain.example/chat-widget-loader.js" async></script>`}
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

        {isAdmin && (
          <TabsContent value="whitelist">
            <div className="flex justify-between items-center mb-4">
              <div>
                <p className="text-sm text-muted-foreground">
                  Control which domains and IP addresses can access your widget
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Leave empty to allow all domains
                </p>
              </div>
              <Button onClick={handleAddNewIp}>
                <Plus className="w-4 h-4 mr-2" />
                Add IP/Domain
              </Button>
            </div>

            <div className="grid gap-4 mb-8">
              {ipWhitelist.map((ip) => (
                <Card key={ip.id}>
                  <CardHeader>
                    <div className="flex justify-between items-start">
                      <div>
                        <CardTitle className="text-lg font-mono">{ip.ip_address}</CardTitle>
                        {ip.description && (
                          <CardDescription>{ip.description}</CardDescription>
                        )}
                      </div>
                      <div className="flex gap-2 items-center">
                        <span className="text-sm text-muted-foreground">
                          {ip.enabled ? '✅ Enabled' : '❌ Disabled'}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingIp(ip)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleDeleteIp(ip.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                </Card>
              ))}
            </div>

            {editingIp && (
              <Card className="border-primary">
                <CardHeader>
                  <CardTitle>
                    {editingIp.id.startsWith('new-') ? 'New IP/Domain' : 'Edit IP/Domain'}
                  </CardTitle>
                  <CardDescription>
                    Add IP addresses or domain names to the whitelist
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="ip_address">IP Address or Domain</Label>
                    <Input
                      id="ip_address"
                      placeholder="192.168.1.1 or example.com"
                      value={editingIp.ip_address}
                      onChange={(e) =>
                        setEditingIp({ ...editingIp, ip_address: e.target.value })
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      IPv4, IPv6 addresses, or domain names are supported
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="description">Description (Optional)</Label>
                    <Input
                      id="description"
                      placeholder="e.g., Office network"
                      value={editingIp.description || ''}
                      onChange={(e) =>
                        setEditingIp({ ...editingIp, description: e.target.value })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="ip_enabled">Enabled</Label>
                      <p className="text-sm text-muted-foreground">
                        Enable or disable this whitelist entry
                      </p>
                    </div>
                    <Switch
                      id="ip_enabled"
                      checked={editingIp.enabled}
                      onCheckedChange={(checked) =>
                        setEditingIp({ ...editingIp, enabled: checked })
                      }
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-4">
                    <Button
                      variant="outline"
                      onClick={() => setEditingIp(null)}
                    >
                      Cancel
                    </Button>
                    <Button onClick={handleSaveIp}>
                      Save Entry
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        )}
      </Tabs>

      <UpgradePrompt
        isOpen={upgradeOpen}
        onClose={closeUpgradePrompt}
        feature={upgradeFeature}
        currentPlan={(subscription?.plan_type || 'free') as 'free' | 'trial' | 'pro' | 'plus'}
      />
    </div>
    </>
  );
}
