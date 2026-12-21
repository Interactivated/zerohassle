import React, { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import type { Json } from "@/integrations/supabase/types";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { 
  Shield, 
  ArrowLeft, 
  Settings, 
  TestTube, 
  Mail, 
  CreditCard, 
  Clock, 
  RefreshCw,
  Trash2,
  Loader2,
  AlertTriangle,
  CheckCircle,
  Users,
  LogOut,
  Activity,
  Rocket,
  Bell,
  Brain
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NotificationLogsViewer } from "@/components/NotificationLogsViewer";
import { CronJobMonitor } from "@/components/CronJobMonitor";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

interface TestModeSettings {
  enabled: boolean;
  simulate_emails: boolean;
  skip_payments: boolean;
}

interface AIModelConfig {
  default_model: string;
  simple_query_model: string;
}

const AVAILABLE_MODELS = [
  { value: 'google/gemini-3-flash-preview', label: 'Gemini 3 Flash Preview', description: 'Fast, next-gen balanced speed & capability' },
  { value: 'google/gemini-3-pro-preview', label: 'Gemini 3 Pro Preview', description: 'Next-gen top-tier reasoning' },
  { value: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Top-tier, complex reasoning & multimodal' },
  { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Balanced cost & quality' },
  { value: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', description: 'Fastest, lowest cost' },
  { value: 'openai/gpt-5', label: 'GPT-5', description: 'Powerful all-rounder, expensive' },
  { value: 'openai/gpt-5-mini', label: 'GPT-5 Mini', description: 'Balanced OpenAI model' },
  { value: 'openai/gpt-5-nano', label: 'GPT-5 Nano', description: 'Fast & cost-effective' },
  { value: 'openai/gpt-5.2', label: 'GPT-5.2', description: 'Latest with enhanced reasoning' },
];

interface SimulatedEmail {
  id: string;
  recipient_email: string;
  subject: string;
  body: string | null;
  email_type: string | null;
  metadata: Json;
  created_at: string;
}

export default function AdminSettings({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testMode, setTestMode] = useState<TestModeSettings>({
    enabled: false,
    simulate_emails: false,
    skip_payments: false,
  });
  const [simulatedEmails, setSimulatedEmails] = useState<SimulatedEmail[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  
  // AI Model Config
  const [aiModelConfig, setAiModelConfig] = useState<AIModelConfig>({
    default_model: 'google/gemini-3-flash-preview',
    simple_query_model: 'google/gemini-2.5-flash-lite',
  });
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  
  // Trial reset
  const [resetEmail, setResetEmail] = useState("");
  const [resettingTrial, setResettingTrial] = useState(false);
  
  // Test trial emails
  const [testEmailAddress, setTestEmailAddress] = useState("");
  const [sendingTestEmails, setSendingTestEmails] = useState(false);
  
  // Widget deployment
  const [promoting, setPromoting] = useState(false);

  useEffect(() => {
    fetchSettings();
    fetchSimulatedEmails();
    fetchAiModelConfig();
  }, []);

  const fetchSettings = async () => {
    try {
      const { data, error } = await supabase
        .from("global_settings")
        .select("*")
        .eq("key", "test_mode")
        .single();

      if (error && error.code !== "PGRST116") throw error;

      if (data && data.value) {
        const value = data.value as unknown as TestModeSettings;
        setTestMode(value);
      }
    } catch (error) {
      console.error("Error fetching settings:", error);
      toast({
        title: "Error",
        description: "Failed to load settings",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchAiModelConfig = async () => {
    try {
      const { data, error } = await supabase
        .from("global_settings")
        .select("*")
        .eq("key", "ai_model_config")
        .single();

      if (error && error.code !== "PGRST116") throw error;

      if (data && data.value) {
        const value = data.value as unknown as AIModelConfig;
        setAiModelConfig(value);
      }
    } catch (error) {
      console.error("Error fetching AI model config:", error);
    }
  };

  const saveAiModelConfig = async (newConfig: AIModelConfig) => {
    setSavingAiConfig(true);
    try {
      const valueToSave = {
        default_model: newConfig.default_model,
        simple_query_model: newConfig.simple_query_model,
      };
      
      const { data: existing } = await supabase
        .from("global_settings")
        .select("id")
        .eq("key", "ai_model_config")
        .single();

      if (existing) {
        const { error } = await supabase
          .from("global_settings")
          .update({ 
            value: valueToSave, 
            updated_at: new Date().toISOString() 
          })
          .eq("key", "ai_model_config");

        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("global_settings")
          .insert([{ 
            key: "ai_model_config",
            value: valueToSave,
            description: "AI model configuration for the chat assistant"
          }]);

        if (error) throw error;
      }

      setAiModelConfig(newConfig);
      toast({
        title: "Success",
        description: "AI model configuration saved",
      });
    } catch (error) {
      console.error("Error saving AI model config:", error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to save AI model config"),
        variant: "destructive",
      });
    } finally {
      setSavingAiConfig(false);
    }
  };

  const fetchSimulatedEmails = async () => {
    try {
      setLoadingEmails(true);
      const { data, error } = await supabase
        .from("simulated_emails")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) throw error;
      setSimulatedEmails(data || []);
    } catch (error) {
      console.error("Error fetching simulated emails:", error);
    } finally {
      setLoadingEmails(false);
    }
  };

  const saveTestMode = async (newSettings: TestModeSettings) => {
    setSaving(true);
    try {
      // Cast to any to work around strict Json type
      const valueToSave = {
        enabled: newSettings.enabled,
        simulate_emails: newSettings.simulate_emails,
        skip_payments: newSettings.skip_payments,
      };
      
      const { error } = await supabase
        .from("global_settings")
        .update({ 
          value: valueToSave, 
          updated_at: new Date().toISOString() 
        })
        .eq("key", "test_mode");

      if (error) throw error;

      setTestMode(newSettings);
      toast({
        title: "Success",
        description: "Test mode settings saved",
      });
    } catch (error) {
      console.error("Error saving settings:", error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTestMode = (enabled: boolean) => {
    const newSettings = { ...testMode, enabled };
    // If disabling test mode, also disable sub-settings
    if (!enabled) {
      newSettings.simulate_emails = false;
      newSettings.skip_payments = false;
    }
    saveTestMode(newSettings);
  };

  const handleToggleSimulateEmails = (simulate_emails: boolean) => {
    saveTestMode({ ...testMode, simulate_emails });
  };

  const handleToggleSkipPayments = (skip_payments: boolean) => {
    saveTestMode({ ...testMode, skip_payments });
  };

  const handleResetTrial = async () => {
    if (!resetEmail.trim()) {
      toast({
        title: "Error",
        description: "Please enter an email address",
        variant: "destructive",
      });
      return;
    }

    setResettingTrial(true);
    try {
      const { data, error } = await supabase.functions.invoke("admin-test-actions", {
        body: { action: "reset_trial", email: resetEmail.trim() },
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: `Trial reset for ${resetEmail}`,
      });
      setResetEmail("");
    } catch (error) {
      console.error("Error resetting trial:", error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to reset trial"),
        variant: "destructive",
      });
    } finally {
      setResettingTrial(false);
    }
  };

  const clearSimulatedEmails = async () => {
    try {
      const { error } = await supabase
        .from("simulated_emails")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000"); // Delete all

      if (error) throw error;

      setSimulatedEmails([]);
      toast({
        title: "Success",
        description: "Simulated emails cleared",
      });
    } catch (error) {
      console.error("Error clearing emails:", error);
      toast({
        title: "Error",
        description: "Failed to clear emails",
        variant: "destructive",
      });
    }
  };

  const handlePromoteToStable = async () => {
    setPromoting(true);
    try {
      const { data, error } = await supabase.functions.invoke('promote-widget-to-stable');
      
      if (error) throw error;
      
      if (data?.error) {
        throw new Error(data.error);
      }

      toast({
        title: "Promotion Started",
        description: data?.message || "Widget promotion workflow triggered successfully. Changes will take effect in 30-60 seconds.",
      });
    } catch (error: unknown) {
      console.error('[AdminSettings] Promote error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to trigger widget promotion';
      toast({
        title: "Promotion Failed",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setPromoting(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  if (loading) {
    return (
      <div className={`${embedded ? "py-12" : "min-h-screen bg-background"} flex items-center justify-center`}>
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const body = (
    <main className={embedded ? "" : "container mx-auto px-4 py-8"}>
      <div className="max-w-4xl mx-auto space-y-6">
        

          
          {/* Test Mode Master Toggle */}
          <Card className={testMode.enabled ? "border-amber-500/50" : ""}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${testMode.enabled ? "bg-amber-500/20" : "bg-muted"}`}>
                    <TestTube className={`h-5 w-5 ${testMode.enabled ? "text-amber-500" : "text-muted-foreground"}`} />
                  </div>
                  <div>
                    <CardTitle className="text-lg">Test Mode</CardTitle>
                    <CardDescription>
                      Enable test mode for QA testing without affecting production data
                    </CardDescription>
                  </div>
                </div>
                <Switch
                  checked={testMode.enabled}
                  onCheckedChange={handleToggleTestMode}
                  disabled={saving}
                />
              </div>
            </CardHeader>
            {testMode.enabled && (
              <CardContent className="space-y-4">
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-500 mt-0.5" />
                    <div>
                      <p className="font-medium text-amber-500">Test Mode is Active</p>
                      <p className="text-sm text-muted-foreground">
                        Some features are modified for testing. Disable test mode before going to production.
                      </p>
                    </div>
                  </div>
                </div>

                <Separator />

                {/* Simulate Emails */}
                <div className="flex items-center justify-between py-2">
                  <div className="flex items-center gap-3">
                    <Mail className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <Label htmlFor="simulate-emails" className="font-medium">Simulate Email Sends</Label>
                      <p className="text-sm text-muted-foreground">
                        Log emails to database instead of actually sending them
                      </p>
                    </div>
                  </div>
                  <Switch
                    id="simulate-emails"
                    checked={testMode.simulate_emails}
                    onCheckedChange={handleToggleSimulateEmails}
                    disabled={saving}
                  />
                </div>

                {/* Skip Payments */}
                <div className="flex items-center justify-between py-2">
                  <div className="flex items-center gap-3">
                    <CreditCard className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <Label htmlFor="skip-payments" className="font-medium">Skip Payment Validation</Label>
                      <p className="text-sm text-muted-foreground">
                        Allow subscription upgrades without Stripe checkout
                      </p>
                    </div>
                  </div>
                  <Switch
                    id="skip-payments"
                    checked={testMode.skip_payments}
                    onCheckedChange={handleToggleSkipPayments}
                    disabled={saving}
                  />
                </div>
              </CardContent>
            )}
          </Card>

          {/* AI Model Configuration */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Brain className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-lg">AI Model Configuration</CardTitle>
                  <CardDescription>
                    Select which AI models power the chat assistant
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Default Model */}
              <div className="space-y-2">
                <Label htmlFor="default-model" className="font-medium">Default Model (Complex Queries)</Label>
                <p className="text-sm text-muted-foreground mb-2">
                  Used for detailed questions, multi-turn conversations, and complex reasoning
                </p>
                <Select
                  value={aiModelConfig.default_model}
                  onValueChange={(value) => saveAiModelConfig({ ...aiModelConfig, default_model: value })}
                  disabled={savingAiConfig}
                >
                  <SelectTrigger id="default-model" className="w-full">
                    <SelectValue placeholder="Select default model" />
                  </SelectTrigger>
                  <SelectContent>
                    {AVAILABLE_MODELS.map((model) => (
                      <SelectItem key={model.value} value={model.value}>
                        <div className="flex flex-col">
                          <span>{model.label}</span>
                          <span className="text-xs text-muted-foreground">{model.description}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Separator />

              {/* Simple Query Model */}
              <div className="space-y-2">
                <Label htmlFor="simple-model" className="font-medium">Simple Query Model (Fast Responses)</Label>
                <p className="text-sm text-muted-foreground mb-2">
                  Used for greetings, short questions (≤5 words), and simple acknowledgments
                </p>
                <Select
                  value={aiModelConfig.simple_query_model}
                  onValueChange={(value) => saveAiModelConfig({ ...aiModelConfig, simple_query_model: value })}
                  disabled={savingAiConfig}
                >
                  <SelectTrigger id="simple-model" className="w-full">
                    <SelectValue placeholder="Select simple query model" />
                  </SelectTrigger>
                  <SelectContent>
                    {AVAILABLE_MODELS.map((model) => (
                      <SelectItem key={model.value} value={model.value}>
                        <div className="flex flex-col">
                          <span>{model.label}</span>
                          <span className="text-xs text-muted-foreground">{model.description}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {savingAiConfig && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-muted">
                  <Clock className="h-5 w-5 text-muted-foreground" />
                </div>
                <div>
                  <CardTitle className="text-lg">Reset Trial Period</CardTitle>
                  <CardDescription>
                    Reset a user's trial period to test the trial flow again
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2">
                <Input
                  placeholder="Enter user email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="max-w-sm"
                />
                <Button 
                  onClick={handleResetTrial}
                  disabled={resettingTrial || !resetEmail.trim()}
                >
                  {resettingTrial ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  Reset Trial
                </Button>
              </div>
              <p className="text-sm text-muted-foreground mt-2">
                This will set the user's plan to "trial" and reset their trial end date to 30 days from now.
              </p>
            </CardContent>
          </Card>

          {/* Simulated Emails Log */}
          {testMode.enabled && testMode.simulate_emails && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-muted">
                      <Mail className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <div>
                      <CardTitle className="text-lg">Simulated Emails</CardTitle>
                      <CardDescription>
                        Emails that would have been sent (showing last 50)
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={fetchSimulatedEmails}
                      disabled={loadingEmails}
                    >
                      {loadingEmails ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4" />
                      )}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          disabled={simulatedEmails.length === 0}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Clear all simulated emails?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This will permanently delete all logged simulated emails.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={clearSimulatedEmails}>
                            Clear All
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {simulatedEmails.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <Mail className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p>No simulated emails yet</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[400px]">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Type</TableHead>
                          <TableHead>Recipient</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Time</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {simulatedEmails.map((email) => (
                          <TableRow key={email.id}>
                            <TableCell>
                              <Badge variant="outline" className="font-mono text-xs">
                                {email.email_type || "email"}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {email.recipient_email}
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate">
                              {email.subject}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {new Date(email.created_at).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>
          )}

          {/* Quick Actions */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-muted">
                  <Settings className="h-5 w-5 text-muted-foreground" />
                </div>
                <div>
                  <CardTitle className="text-lg">Quick Test Actions</CardTitle>
                  <CardDescription>
                    Common actions for testing different scenarios
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Send Test Trial Emails */}
              <div className="p-4 border rounded-lg space-y-3">
                <div className="flex items-center gap-2">
                  <Mail className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium">Send Test Trial Emails</p>
                    <p className="text-xs text-muted-foreground">
                      Send all 4 trial notification emails (3-day, 2-day, 1-day warning + expired)
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Enter recipient email"
                    value={testEmailAddress}
                    onChange={(e) => setTestEmailAddress(e.target.value)}
                    className="flex-1"
                  />
                  <Button
                    onClick={async () => {
                      if (!testEmailAddress.trim()) {
                        toast({ title: "Error", description: "Please enter an email address", variant: "destructive" });
                        return;
                      }
                      setSendingTestEmails(true);
                      try {
                        const { data, error } = await supabase.functions.invoke("admin-test-actions", {
                          body: { action: "send_test_trial_emails", email: testEmailAddress.trim() },
                        });
                        if (error) throw error;
                        toast({ 
                          title: "Success", 
                          description: data?.message || `Test emails sent to ${testEmailAddress}` 
                        });
                        setTestEmailAddress("");
                      } catch (e) {
                        toast({ title: "Error", description: getErrorMessage(e), variant: "destructive" });
                      } finally {
                        setSendingTestEmails(false);
                      }
                    }}
                    disabled={sendingTestEmails || !testEmailAddress.trim()}
                  >
                    {sendingTestEmails ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Send"
                    )}
                  </Button>
                </div>
              </div>

              <Separator />

              <div className="grid gap-4 sm:grid-cols-2">
                <Button
                  variant="outline"
                  className="justify-start h-auto py-3"
                  onClick={() => {
                    supabase.functions.invoke("admin-test-actions", {
                      body: { action: "trigger_trial_check" },
                    }).then(() => {
                      toast({ title: "Success", description: "Trial check triggered" });
                    }).catch((e) => {
                      toast({ title: "Error", description: e.message, variant: "destructive" });
                    });
                  }}
                >
                  <Clock className="h-5 w-5 mr-3" />
                  <div className="text-left">
                    <p className="font-medium">Trigger Trial Check</p>
                    <p className="text-xs text-muted-foreground">Run the trial expiration check now</p>
                  </div>
                </Button>

                <Button
                  variant="outline"
                  className="justify-start h-auto py-3"
                  onClick={() => {
                    supabase.functions.invoke("admin-test-actions", {
                      body: { action: "trigger_daily_recap" },
                    }).then(() => {
                      toast({ title: "Success", description: "Daily recap triggered" });
                    }).catch((e) => {
                      toast({ title: "Error", description: e.message, variant: "destructive" });
                    });
                  }}
                >
                  <Mail className="h-5 w-5 mr-3" />
                  <div className="text-left">
                    <p className="font-medium">Trigger Daily Recap</p>
                    <p className="text-xs text-muted-foreground">Send daily recap emails now</p>
                  </div>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Notification Logs Viewer */}
          <NotificationLogsViewer />

          {/* Widget Deployment */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Rocket className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-lg">Widget Deployment</CardTitle>
                  <CardDescription>
                    Promote tested canary changes to all stable widgets
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 bg-muted rounded-lg space-y-2">
                <p className="text-sm font-medium">Deployment Flow:</p>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li>1. Code changes are pushed to GitHub</li>
                  <li>2. GitHub Actions builds and deploys to <span className="font-medium text-yellow-600">Canary</span></li>
                  <li>3. Test changes on widgets set to Canary version</li>
                  <li>4. Click "Promote to Stable" to deploy to all production widgets</li>
                </ul>
              </div>
              
              <Button 
                onClick={handlePromoteToStable} 
                disabled={promoting}
                className="flex items-center gap-2"
              >
                {promoting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Promoting...
                  </>
                ) : (
                  <>
                    <Rocket className="h-4 w-4" />
                    Promote Canary to Stable
                  </>
                )}
              </Button>
              
              <p className="text-xs text-muted-foreground">
                This triggers a GitHub Actions workflow that copies the canary widget build to stable. 
                The promotion typically takes 30-60 seconds to complete.
              </p>
            </CardContent>
          </Card>

        {/* Cron Job Monitor */}
        <CronJobMonitor />
      </div>
    </main>
  );

  if (embedded) return body;

  return (
    <>
      <SEOHead
        title="Admin Settings - ZeroHassle AI"
        description="Configure system settings, test mode, AI models, and background jobs."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
        <header className="border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="container mx-auto px-4 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
                  <ArrowLeft className="h-5 w-5" />
                </Button>
                <div className="flex items-center gap-2">
                  <Shield className="h-6 w-6 text-primary" />
                  <h1 className="text-xl font-bold">Admin Settings</h1>
                </div>
                {testMode.enabled && (
                  <Badge variant="outline" className="bg-amber-500/10 text-amber-500 border-amber-500/30">
                    <TestTube className="h-3 w-3 mr-1" />
                    Test Mode Active
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => navigate("/admin/users")}>
                  <Users className="h-4 w-4 mr-2" />
                  Users
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate("/admin/health")}>
                  <Activity className="h-4 w-4 mr-2" />
                  Health
                </Button>
                <Button variant="ghost" size="icon" onClick={handleLogout}>
                  <LogOut className="h-5 w-5" />
                </Button>
              </div>
            </div>
          </div>
        </header>
        {body}
      </div>
    </>
  );
}
