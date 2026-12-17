import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Cookie, Settings, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface CookiePreferences {
  essential: boolean;
  analytics: boolean;
  marketing: boolean;
  timestamp: string;
  version: string;
}

const COOKIE_VERSION = "1.0";
const STORAGE_KEY = "zerohassle_cookie_consent";

export const CookieConsent = () => {
  const [showBanner, setShowBanner] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [preferences, setPreferences] = useState<CookiePreferences>({
    essential: true,
    analytics: false,
    marketing: false,
    timestamp: "",
    version: COOKIE_VERSION,
  });

  useEffect(() => {
    const savedPreferences = localStorage.getItem(STORAGE_KEY);
    if (savedPreferences) {
      const parsed = JSON.parse(savedPreferences) as CookiePreferences;
      // Show banner again if version changed
      if (parsed.version !== COOKIE_VERSION) {
        setShowBanner(true);
      }
      setPreferences(parsed);
    } else {
      // No saved preferences, show banner
      setShowBanner(true);
    }
  }, []);

  const savePreferences = async (prefs: CookiePreferences) => {
    const finalPrefs = {
      ...prefs,
      timestamp: new Date().toISOString(),
      version: COOKIE_VERSION,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(finalPrefs));
    setPreferences(finalPrefs);
    setShowBanner(false);
    setShowSettings(false);

    // Record consent in database if user is logged in
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        // Insert consent records for each type
        const consentRecords = [
          { consent_type: 'cookies_essential', consented: true },
          { consent_type: 'cookies_analytics', consented: prefs.analytics },
          { consent_type: 'cookies_marketing', consented: prefs.marketing },
        ];

        for (const record of consentRecords) {
          await supabase.from('consent_records').insert({
            user_id: user.id,
            consent_type: record.consent_type,
            version: COOKIE_VERSION,
            consented: record.consented,
            ip_address: null, // Could be captured server-side
            user_agent: navigator.userAgent,
          });
        }
      }
    } catch (error) {
      console.error('Failed to record consent:', error);
    }
  };

  const acceptAll = () => {
    savePreferences({
      ...preferences,
      analytics: true,
      marketing: true,
    });
  };

  const acceptEssential = () => {
    savePreferences({
      ...preferences,
      analytics: false,
      marketing: false,
    });
  };

  const saveCustomPreferences = () => {
    savePreferences(preferences);
  };

  if (!showBanner && !showSettings) {
    return null;
  }

  return (
    <>
      {/* Main Cookie Banner */}
      {showBanner && !showSettings && (
        <div className="fixed bottom-0 left-0 right-0 z-50 p-4 bg-background/95 backdrop-blur-sm border-t border-border shadow-lg">
          <div className="container max-w-6xl mx-auto">
            <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
              <div className="flex items-start gap-3 flex-1">
                <Cookie className="h-6 w-6 text-primary mt-1 shrink-0" />
                <div>
                  <h3 className="font-semibold text-foreground">We value your privacy</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    This app uses cookies to keep you signed in and remember your preferences.
                    Essential cookies are required for login. Optional cookies are off until you allow them.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <Button variant="outline" size="sm" onClick={() => setShowSettings(true)}>
                  <Settings className="h-4 w-4 mr-2" />
                  Customize
                </Button>
                <Button variant="outline" size="sm" onClick={acceptEssential}>
                  Essential Only
                </Button>
                <Button size="sm" onClick={acceptAll}>
                  Accept All
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cookie Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <CardHeader className="relative">
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-4 top-4"
                onClick={() => {
                  setShowSettings(false);
                  if (!localStorage.getItem(STORAGE_KEY)) {
                    setShowBanner(true);
                  }
                }}
              >
                <X className="h-4 w-4" />
              </Button>
              <CardTitle className="flex items-center gap-2">
                <Cookie className="h-5 w-5" />
                Cookie Preferences
              </CardTitle>
              <CardDescription>
                Manage your cookie preferences. Essential cookies are always enabled as they are necessary for the website to function properly.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Essential Cookies */}
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="font-medium">Essential Cookies</Label>
                  <p className="text-sm text-muted-foreground">
                    Required for the website to function. Cannot be disabled.
                  </p>
                </div>
                <Switch checked={true} disabled />
              </div>

              {/* Analytics Cookies */}
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="font-medium">Analytics Cookies</Label>
                  <p className="text-sm text-muted-foreground">
                    Help us understand how visitors interact with our website.
                  </p>
                </div>
                <Switch
                  checked={preferences.analytics}
                  onCheckedChange={(checked) =>
                    setPreferences({ ...preferences, analytics: checked })
                  }
                />
              </div>

              {/* Marketing Cookies */}
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="font-medium">Marketing Cookies</Label>
                  <p className="text-sm text-muted-foreground">
                    Used to deliver relevant advertisements and track campaigns.
                  </p>
                </div>
                <Switch
                  checked={preferences.marketing}
                  onCheckedChange={(checked) =>
                    setPreferences({ ...preferences, marketing: checked })
                  }
                />
              </div>

              <div className="flex gap-2 pt-4">
                <Button variant="outline" className="flex-1" onClick={acceptEssential}>
                  Essential Only
                </Button>
                <Button className="flex-1" onClick={saveCustomPreferences}>
                  Save Preferences
                </Button>
              </div>

              <p className="text-xs text-muted-foreground text-center">
                You can change your preferences at any time by clicking "Cookie Settings" in the footer.
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
};

// Export a function to open cookie settings from anywhere
export const openCookieSettings = () => {
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event('open-cookie-settings'));
};

export default CookieConsent;
