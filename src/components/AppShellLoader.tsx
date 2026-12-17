import { useState, useEffect } from "react";
import { Loader2, RefreshCw, Trash2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clearAuthCacheAndReload, reloadPage } from "@/utils/authRecovery";

interface AppShellLoaderProps {
  routePath?: string;
}

export const AppShellLoader = ({ routePath }: AppShellLoaderProps) => {
  const [showRecovery, setShowRecovery] = useState(false);
  const [showLoginOption, setShowLoginOption] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setShowRecovery(true);
    }, 3000); // Show recovery options after 3 seconds (faster feedback)

    // After 8 seconds, also show a direct login option
    const loginTimer = setTimeout(() => {
      setShowLoginOption(true);
    }, 8000);

    return () => {
      clearTimeout(timer);
      clearTimeout(loginTimer);
    };
  }, []);

  const getLoadingMessage = () => {
    if (routePath?.includes("support-dashboard")) {
      return "Loading support dashboard…";
    }
    if (routePath?.includes("widget")) {
      return "Loading widgets…";
    }
    if (routePath?.includes("auth")) {
      return "Checking authentication…";
    }
    return "Loading…";
  };

  const goToLogin = () => {
    // Clear auth data and redirect to login page
    if (typeof window !== 'undefined') {
      // Clear any stale auth data
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('supabase'))) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(key => localStorage.removeItem(key));
      
      // Redirect to login
      window.location.href = '/auth';
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-muted-foreground">{getLoadingMessage()}</p>

        {showRecovery && (
          <div className="mt-6 flex flex-col items-center gap-4 p-4 rounded-lg border bg-card">
            <p className="text-sm text-muted-foreground text-center">
              Taking longer than expected?
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={reloadPage}
                className="gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                Reload app
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={clearAuthCacheAndReload}
                className="gap-2"
              >
                <Trash2 className="h-4 w-4" />
                Clear cache & reload
              </Button>
            </div>
            
            {showLoginOption && (
              <div className="w-full pt-2 border-t">
                <p className="text-xs text-muted-foreground text-center mb-2">
                  Still stuck? Try logging in again:
                </p>
                <Button
                  variant="default"
                  size="sm"
                  onClick={goToLogin}
                  className="w-full gap-2"
                >
                  <LogIn className="h-4 w-4" />
                  Go to Login
                </Button>
              </div>
            )}
            
            <p className="text-xs text-muted-foreground text-center max-w-xs">
              If you recently updated the app, clearing the cache may help.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
