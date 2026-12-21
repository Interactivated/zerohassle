import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import { 
  Bug, 
  RefreshCw, 
  Copy, 
  ChevronDown, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  Loader2
} from "lucide-react";

interface DebugInfo {
  permission: NotificationPermission | "unsupported";
  isSupported: {
    notification: boolean;
    serviceWorker: boolean;
    pushManager: boolean;
  };
  serviceWorker: {
    registered: boolean;
    scope?: string;
    state?: string;
    scriptURL?: string;
  };
  subscription: {
    exists: boolean;
    endpoint?: string;
    expirationTime?: number | null;
  };
  backend: {
    hasSubscription: boolean;
    subscriptionCount: number;
    currentEndpointSynced: boolean;
  };
}

interface NotificationLog {
  id: string;
  created_at: string;
  success: boolean;
  error_message: string | null;
  provider_response: { statusCode?: number } | null;
  subject: string | null;
}

interface UserInfo {
  id: string;
  email: string | null;
}

export const PushNotificationDebugPanel = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [debugInfo, setDebugInfo] = useState<DebugInfo | null>(null);
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);

  const fetchDebugInfo = useCallback(async () => {
    setLoading(true);
    try {
      // Check browser support
      const isSupported = {
        notification: "Notification" in window,
        serviceWorker: "serviceWorker" in navigator,
        pushManager: "PushManager" in window,
      };

      const permission = isSupported.notification 
        ? Notification.permission 
        : "unsupported";

      // Check service worker
      let swInfo: DebugInfo["serviceWorker"] = { registered: false };
      if (isSupported.serviceWorker) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration) {
          swInfo = {
            registered: true,
            scope: registration.scope,
            state: registration.active?.state ?? registration.waiting?.state ?? registration.installing?.state ?? "unknown",
            scriptURL: registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? registration.installing?.scriptURL,
          };
        }
      }

      // Check push subscription
      let subscriptionInfo: DebugInfo["subscription"] = { exists: false };
      if (isSupported.serviceWorker && isSupported.pushManager) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration) {
          const subscription = await registration.pushManager.getSubscription();
          if (subscription) {
            subscriptionInfo = {
              exists: true,
              endpoint: subscription.endpoint,
              expirationTime: subscription.expirationTime,
            };
          }
        }
      }

      // Check backend subscription
      const backendInfo: DebugInfo["backend"] = { 
        hasSubscription: false, 
        subscriptionCount: 0,
        currentEndpointSynced: false 
      };
      
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        // Set user info
        setUserInfo({
          id: session.user.id,
          email: session.user.email ?? null,
        });

        const { data: subs } = await supabase
          .from("push_subscriptions")
          .select("endpoint")
          .eq("user_id", session.user.id);

        backendInfo.subscriptionCount = subs?.length ?? 0;
        backendInfo.hasSubscription = backendInfo.subscriptionCount > 0;
        
        if (subscriptionInfo.endpoint && subs) {
          backendInfo.currentEndpointSynced = subs.some(
            s => s.endpoint === subscriptionInfo.endpoint
          );
        }

        // Fetch notification logs
        const { data: logData } = await supabase
          .from("notification_logs")
          .select("id, created_at, success, error_message, provider_response, subject")
          .eq("recipient_id", session.user.id)
          .eq("notification_type", "push")
          .order("created_at", { ascending: false })
          .limit(5);

        setLogs((logData as NotificationLog[]) ?? []);
      } else {
        setUserInfo(null);
      }

      setDebugInfo({
        permission,
        isSupported,
        serviceWorker: swInfo,
        subscription: subscriptionInfo,
        backend: backendInfo,
      });
    } catch (error) {
      console.error("[Debug] Error fetching debug info:", error);
      toast.error("Failed to fetch debug info");
    } finally {
      setLoading(false);
    }
  }, []);

  const syncSubscription = async () => {
    setSyncing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        toast.error("Not logged in");
        return;
      }

      console.log("[Debug] Syncing subscription for user:", session.user.id);

      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        toast.error("No service worker registration");
        return;
      }

      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        toast.error("No browser push subscription - enable notifications first");
        return;
      }

      const subscriptionJson = subscription.toJSON();
      const p256dh = subscriptionJson.keys?.p256dh || "";
      const auth = subscriptionJson.keys?.auth || "";

      console.log("[Debug] Subscription endpoint:", subscription.endpoint.substring(0, 60) + "...");

      // First, check if this exact subscription already exists
      const { data: existing } = await supabase
        .from("push_subscriptions")
        .select("id")
        .eq("user_id", session.user.id)
        .eq("endpoint", subscription.endpoint)
        .maybeSingle();

      if (existing) {
        // Update existing
        const { error } = await supabase
          .from("push_subscriptions")
          .update({
            p256dh,
            auth,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id);

        if (error) {
          console.error("[Debug] Update error:", error);
          throw error;
        }
        console.log("[Debug] Updated existing subscription");
      } else {
        // Insert new
        const { error } = await supabase
          .from("push_subscriptions")
          .insert({
            user_id: session.user.id,
            endpoint: subscription.endpoint,
            p256dh,
            auth,
          });

        if (error) {
          console.error("[Debug] Insert error:", error);
          throw error;
        }
        console.log("[Debug] Inserted new subscription");
      }

      toast.success("Subscription synced to backend!");
      await fetchDebugInfo();
    } catch (error) {
      console.error("[Debug] Sync error:", error);
      const message = error instanceof Error ? error.message : "Unknown error";
      toast.error(`Failed to sync: ${message}`);
    } finally {
      setSyncing(false);
    }
  };

  const copyDebugInfo = () => {
    if (!debugInfo) return;
    
    const info = {
      ...debugInfo,
      subscription: {
        ...debugInfo.subscription,
        endpoint: debugInfo.subscription.endpoint 
          ? `${debugInfo.subscription.endpoint.substring(0, 60)}...` 
          : undefined,
      },
      logs: logs.map(l => ({
        time: l.created_at,
        success: l.success,
        error: l.error_message,
        status: l.provider_response?.statusCode,
      })),
      userAgent: navigator.userAgent,
      timestamp: new Date().toISOString(),
    };
    
    navigator.clipboard.writeText(JSON.stringify(info, null, 2));
    toast.success("Debug info copied to clipboard");
  };

  useEffect(() => {
    if (isOpen && !debugInfo) {
      fetchDebugInfo();
    }
  }, [isOpen, debugInfo, fetchDebugInfo]);

  const StatusBadge = ({ ok, label }: { ok: boolean; label: string }) => (
    <Badge variant={ok ? "default" : "destructive"} className="gap-1">
      {ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
      {label}
    </Badge>
  );

  const PermissionBadge = ({ permission }: { permission: string }) => {
    const variant = permission === "granted" ? "default" : permission === "denied" ? "destructive" : "secondary";
    const Icon = permission === "granted" ? CheckCircle2 : permission === "denied" ? XCircle : AlertCircle;
    return (
      <Badge variant={variant} className="gap-1">
        <Icon className="h-3 w-3" />
        {permission}
      </Badge>
    );
  };

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="mt-3">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="w-full justify-between text-muted-foreground">
          <span className="flex items-center gap-2">
            <Bug className="h-4 w-4" />
            Push Notification Debug
          </span>
          <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
        </Button>
      </CollapsibleTrigger>
      
      <CollapsibleContent className="mt-2 space-y-4 rounded-lg border bg-muted/30 p-4 text-sm">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : debugInfo ? (
          <>
            {/* Logged-in User */}
            <div className="space-y-2">
              <h4 className="font-medium">Logged-in User</h4>
              {userInfo ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {userInfo.email || "No email"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-mono truncate">
                    ID: {userInfo.id}
                  </p>
                </div>
              ) : (
                <Badge variant="destructive">Not logged in</Badge>
              )}
            </div>

            {/* Permission & Support */}
            <div className="space-y-2">
              <h4 className="font-medium">Permission & Support</h4>
              <div className="flex flex-wrap gap-2">
                <PermissionBadge permission={debugInfo.permission} />
                <StatusBadge ok={debugInfo.isSupported.notification} label="Notification API" />
                <StatusBadge ok={debugInfo.isSupported.serviceWorker} label="Service Worker" />
                <StatusBadge ok={debugInfo.isSupported.pushManager} label="Push Manager" />
              </div>
              {debugInfo.permission === "denied" && (
                <p className="text-xs text-destructive">
                  Notifications are blocked. Enable them in your browser settings (Chrome → Site Settings → Notifications).
                </p>
              )}
            </div>

            {/* Service Worker */}
            <div className="space-y-2">
              <h4 className="font-medium">Service Worker</h4>
              <div className="flex flex-wrap gap-2">
                <StatusBadge ok={debugInfo.serviceWorker.registered} label={debugInfo.serviceWorker.registered ? "Registered" : "Not Registered"} />
                {debugInfo.serviceWorker.state && (
                  <Badge variant="outline">{debugInfo.serviceWorker.state}</Badge>
                )}
              </div>
              {debugInfo.serviceWorker.scope && (
                <p className="text-xs text-muted-foreground truncate">
                  Scope: {debugInfo.serviceWorker.scope}
                </p>
              )}
            </div>

            {/* Browser Subscription */}
            <div className="space-y-2">
              <h4 className="font-medium">Browser Subscription</h4>
              <StatusBadge ok={debugInfo.subscription.exists} label={debugInfo.subscription.exists ? "Active" : "None"} />
              {debugInfo.subscription.endpoint && (
                <div className="flex items-center gap-2">
                  <code className="text-xs bg-muted px-2 py-1 rounded truncate flex-1">
                    {debugInfo.subscription.endpoint.substring(0, 50)}...
                  </code>
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    className="h-6 w-6"
                    onClick={() => {
                      navigator.clipboard.writeText(debugInfo.subscription.endpoint!);
                      toast.success("Endpoint copied");
                    }}
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </div>
              )}
            </div>

            {/* Backend Sync Status */}
            <div className="space-y-2">
              <h4 className="font-medium">Backend Sync</h4>
              <div className="flex flex-wrap gap-2">
                <StatusBadge 
                  ok={debugInfo.backend.hasSubscription} 
                  label={`${debugInfo.backend.subscriptionCount} subscription(s) in DB`} 
                />
                {debugInfo.subscription.exists && (
                  <StatusBadge 
                    ok={debugInfo.backend.currentEndpointSynced} 
                    label={debugInfo.backend.currentEndpointSynced ? "This device synced" : "This device NOT synced"} 
                  />
                )}
              </div>
              {debugInfo.subscription.exists && !debugInfo.backend.currentEndpointSynced && (
                <Button 
                  size="sm" 
                  variant="secondary" 
                  onClick={syncSubscription}
                  disabled={syncing}
                  className="mt-2"
                >
                  {syncing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Syncing...
                    </>
                  ) : (
                    "Sync subscription to backend"
                  )}
                </Button>
              )}
            </div>

            {/* Last Delivery Results */}
            <div className="space-y-2">
              <h4 className="font-medium">Last Delivery Results</h4>
              {logs.length === 0 ? (
                <p className="text-xs text-muted-foreground">No push notification attempts logged yet.</p>
              ) : (
                <div className="space-y-1">
                  {logs.map((log) => (
                    <div 
                      key={log.id} 
                      className="flex items-center justify-between text-xs p-2 rounded bg-background"
                    >
                      <div className="flex items-center gap-2">
                        {log.success ? (
                          <CheckCircle2 className="h-3 w-3 text-green-500" />
                        ) : (
                          <XCircle className="h-3 w-3 text-destructive" />
                        )}
                        <span className="text-muted-foreground">
                          {new Date(log.created_at).toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {log.provider_response?.statusCode && (
                          <Badge variant="outline" className="text-[10px]">
                            {log.provider_response.statusCode}
                          </Badge>
                        )}
                        {log.error_message && (
                          <span className="text-destructive truncate max-w-[120px]" title={log.error_message}>
                            {log.error_message}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-2 pt-2 border-t">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={fetchDebugInfo}
                disabled={loading}
              >
                <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={copyDebugInfo}
              >
                <Copy className="h-4 w-4 mr-2" />
                Copy Debug Info
              </Button>
            </div>
          </>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
};
