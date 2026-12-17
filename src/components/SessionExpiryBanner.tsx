import { useState, useEffect, useCallback } from "react";
import { useAuthSession } from "@/hooks/useAuthSession";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Clock, RefreshCw, X } from "lucide-react";

const WARNING_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes before expiry
const CHECK_INTERVAL_MS = 30 * 1000; // Check every 30 seconds

export function SessionExpiryBanner() {
  const { session, refreshSession } = useAuthSession();
  const [showWarning, setShowWarning] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const checkExpiry = useCallback(() => {
    if (!session?.expires_at || dismissed) {
      setShowWarning(false);
      return;
    }

    const expiresAt = session.expires_at * 1000; // Convert to milliseconds
    const now = Date.now();
    const remaining = expiresAt - now;

    if (remaining <= WARNING_THRESHOLD_MS && remaining > 0) {
      setShowWarning(true);
      setTimeRemaining(remaining);
    } else if (remaining <= 0) {
      // Session has expired
      setShowWarning(false);
    } else {
      setShowWarning(false);
    }
  }, [session?.expires_at, dismissed]);

  useEffect(() => {
    checkExpiry();
    const interval = setInterval(checkExpiry, CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [checkExpiry]);

  // Update countdown every second when warning is shown
  useEffect(() => {
    if (!showWarning || timeRemaining === null) return;

    const interval = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev === null || prev <= 1000) return null;
        return prev - 1000;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [showWarning]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshSession();
      setShowWarning(false);
      setDismissed(false);
    } catch (error) {
      console.error("Failed to refresh session:", error);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    setShowWarning(false);
  };

  const formatTime = (ms: number) => {
    const minutes = Math.floor(ms / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);
    if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
  };

  if (!showWarning || timeRemaining === null) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-50 p-2 sm:p-4">
      <Alert className="max-w-2xl mx-auto border-amber-500/50 bg-amber-500/10 backdrop-blur-sm shadow-lg">
        <Clock className="h-4 w-4 text-amber-500" />
        <AlertDescription className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <span className="text-amber-700 dark:text-amber-400 font-medium">
            Your session expires in {formatTime(timeRemaining)}. Refresh to stay logged in.
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleRefresh}
              disabled={refreshing}
              className="gap-2 border-amber-500/30 hover:bg-amber-500/10"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Refresh Session
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={handleDismiss}
              className="h-8 w-8 text-amber-500 hover:text-amber-600"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    </div>
  );
}
