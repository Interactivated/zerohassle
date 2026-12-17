import { useState } from "react";
import { Bell, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePushNotifications } from "@/hooks/usePushNotifications";

export const PushNotificationBanner = () => {
  // Use localStorage so dismiss persists across sessions
  const [dismissed, setDismissed] = useState(() => {
    return localStorage.getItem("push-banner-dismissed") === "true";
  });

  const { isSupported, isSubscribed, isLoading, permission, subscribe } = usePushNotifications();

  // Don't show if not supported, already subscribed, dismissed, or notifications are blocked.
  if (!isSupported || isSubscribed || dismissed || permission === "denied") {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    localStorage.setItem("push-banner-dismissed", "true");
  };

  const handleEnable = async () => {
    const success = await subscribe();
    if (success) {
      setDismissed(true);
      localStorage.setItem("push-banner-dismissed", "true");
    }
  };

  return (
    <div className="bg-primary/10 border-b border-primary/20 px-4 py-3">
      <div className="flex items-center justify-between gap-3 max-w-7xl mx-auto">
        <div className="flex items-center gap-3 flex-1">
          <Bell className="h-5 w-5 text-primary shrink-0" />
          <div className="text-sm">
            <span>
              <strong>Enable push notifications</strong> to get alerted when visitors request live support – even
              when the dashboard is closed.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button size="sm" onClick={handleEnable} disabled={isLoading}>
            {isLoading ? "Enabling..." : "Enable"}
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleDismiss}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

