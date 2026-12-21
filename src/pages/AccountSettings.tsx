import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { 
  ArrowLeft, 
  Download, 
  Shield, 
  FileText, 
  Bell, 
  Loader2,
  CheckCircle,
  XCircle,
  Clock
} from "lucide-react";
import { DeletionRequestSection } from "@/components/DeletionRequestSection";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { PasskeyManagement } from "@/components/PasskeyManagement";

interface ConsentRecord {
  id: string;
  consent_type: string;
  consented: boolean;
  consented_at: string | null;
  version: string;
}

export default function AccountSettings() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<string | null>(null);

  useEffect(() => {
    fetchUserData();
    fetchConsents();
  }, []);

  const fetchUserData = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        navigate('/auth');
        return;
      }
      setUserEmail(session.user.email || null);
      setCreatedAt(session.user.created_at);
    } catch (error) {
      console.error('Error fetching user data:', error);
    }
  };

  const fetchConsents = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('consent_records')
        .select('*')
        .eq('user_id', session.user.id)
        .order('consented_at', { ascending: false });

      if (error) throw error;

      setConsents(data || []);
      
      // Find marketing consent
      const marketing = data?.find(c => c.consent_type === 'marketing');
      setMarketingConsent(marketing?.consented || false);
    } catch (error) {
      console.error('Error fetching consents:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleExportData = async () => {
    setExportLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in", variant: "destructive" });
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/export-user-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to export data');
      }

      const exportData = await response.json();
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zerohassle-data-export-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      toast({ title: "Success", description: "Your data has been downloaded" });
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setExportLoading(false);
    }
  };

  const handleMarketingConsentChange = async (checked: boolean) => {
    setSavingConsent(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in", variant: "destructive" });
        return;
      }

      // Upsert consent record
      const { error } = await supabase
        .from('consent_records')
        .upsert({
          user_id: session.user.id,
          consent_type: 'marketing',
          consented: checked,
          consented_at: new Date().toISOString(),
          version: '1.0',
          ip_address: null,
          user_agent: navigator.userAgent,
        }, {
          onConflict: 'user_id,consent_type',
        });

      if (error) throw error;

      setMarketingConsent(checked);
      toast({ 
        title: "Preferences Updated", 
        description: checked 
          ? "You will receive marketing communications" 
          : "You have opted out of marketing communications" 
      });
      
      fetchConsents();
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingConsent(false);
    }
  };

  const getConsentLabel = (type: string): string => {
    const labels: Record<string, string> = {
      'terms': 'Terms of Service',
      'privacy': 'Privacy Policy',
      'marketing': 'Marketing Communications',
      'cookies': 'Cookie Consent',
    };
    return labels[type] || type;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <>
      <SEOHead
        title="Account Settings - ZeroHassle AI"
        description="Manage your account information, privacy preferences, and communication settings."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
      <div className="container max-w-4xl py-8 px-4">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <Button variant="ghost" size="icon" onClick={() => navigate('/widget')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold">Account Settings</h1>
            <p className="text-muted-foreground">Manage your account and privacy preferences</p>
          </div>
        </div>

        {/* Account Info */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              Account Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label className="text-muted-foreground text-sm">Email Address</Label>
                <p className="font-medium">{userEmail || 'Not available'}</p>
              </div>
              <div>
                <Label className="text-muted-foreground text-sm">Account Created</Label>
                <p className="font-medium">
                  {createdAt ? new Date(createdAt).toLocaleDateString() : 'Not available'}
                </p>
              </div>
            </div>
            <Separator />
            <div className="flex flex-col sm:flex-row gap-3">
              <Link to="/change-password">
                <Button variant="outline" className="w-full sm:w-auto">
                  Change Password
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Passkey Management */}
        <PasskeyManagement />

        {/* Data Export */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Download className="h-5 w-5 text-primary" />
              Export Your Data
            </CardTitle>
            <CardDescription>
              Download a copy of all your personal data in JSON format (GDPR Right to Access)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button 
              onClick={handleExportData} 
              disabled={exportLoading}
              className="gap-2"
            >
              {exportLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Preparing Export...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  Download My Data
                </>
              )}
            </Button>
            <p className="text-xs text-muted-foreground mt-2">
              Includes your widgets, conversations, tickets, and consent records
            </p>
          </CardContent>
        </Card>

        {/* Consent Management */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-primary" />
              Communication Preferences
            </CardTitle>
            <CardDescription>
              Manage your consent preferences for communications
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="marketing">Marketing Communications</Label>
                <p className="text-sm text-muted-foreground">
                  Receive updates about new features, tips, and promotions
                </p>
              </div>
              <Switch
                id="marketing"
                checked={marketingConsent}
                onCheckedChange={handleMarketingConsentChange}
                disabled={savingConsent}
              />
            </div>

            <Separator />

            <div>
              <h4 className="font-medium mb-3">Consent History</h4>
              {consents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No consent records found</p>
              ) : (
                <div className="space-y-3">
                  {consents.map((consent) => (
                    <div 
                      key={consent.id} 
                      className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                    >
                      <div className="flex items-center gap-3">
                        {consent.consented ? (
                          <CheckCircle className="h-4 w-4 text-green-500" />
                        ) : (
                          <XCircle className="h-4 w-4 text-destructive" />
                        )}
                        <div>
                          <p className="font-medium text-sm">{getConsentLabel(consent.consent_type)}</p>
                          <p className="text-xs text-muted-foreground">
                            Version {consent.version}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <Badge variant={consent.consented ? "default" : "secondary"} className="mb-1">
                          {consent.consented ? 'Accepted' : 'Declined'}
                        </Badge>
                        <p className="text-xs text-muted-foreground">
                          {consent.consented_at 
                            ? new Date(consent.consented_at).toLocaleDateString()
                            : 'N/A'
                          }
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Legal Documents */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Legal Documents
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <Link to="/privacy">
                <Button variant="outline" className="w-full sm:w-auto gap-2">
                  <FileText className="h-4 w-4" />
                  Privacy Policy
                </Button>
              </Link>
              <Link to="/terms">
                <Button variant="outline" className="w-full sm:w-auto gap-2">
                  <FileText className="h-4 w-4" />
                  Terms of Service
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Account Deletion */}
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <Clock className="h-5 w-5" />
              Delete Account
            </CardTitle>
            <CardDescription>
              Permanently delete your account and all associated data (GDPR Right to Erasure)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeletionRequestSection />
          </CardContent>
        </Card>
      </div>
    </div>
    </>
  );
}