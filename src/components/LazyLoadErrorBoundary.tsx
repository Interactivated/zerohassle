import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class LazyLoadErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[LazyLoadErrorBoundary] Caught error:", error, errorInfo);
  }

  private isChunkLoadError(): boolean {
    const { error } = this.state;
    if (!error) return false;
    
    const message = error.message.toLowerCase();
    return (
      message.includes("failed to fetch dynamically imported module") ||
      message.includes("loading chunk") ||
      message.includes("loading css chunk") ||
      message.includes("dynamically imported module")
    );
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleClearCacheAndReload = async () => {
    try {
      // Clear all caches
      if ("caches" in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((name) => caches.delete(name)));
      }

      // Unregister service workers
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.unregister()));
      }

      // Reload the page
      window.location.reload();
    } catch (err) {
      console.error("[LazyLoadErrorBoundary] Error clearing cache:", err);
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      const isChunkError = this.isChunkLoadError();

      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
          <div className="flex flex-col items-center gap-4 max-w-md text-center">
            <AlertTriangle className="h-12 w-12 text-amber-500" />
            <h1 className="text-xl font-semibold">
              {isChunkError ? "Update Required" : "Something went wrong"}
            </h1>
            <p className="text-muted-foreground">
              {isChunkError
                ? "The app has been updated and needs to reload to get the latest version."
                : "An error occurred while loading the application."}
            </p>

            <div className="flex flex-col sm:flex-row gap-2 mt-4">
              <Button
                variant="default"
                onClick={this.handleReload}
                className="gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                Reload
              </Button>
              <Button
                variant="outline"
                onClick={this.handleClearCacheAndReload}
                className="gap-2"
              >
                <Trash2 className="h-4 w-4" />
                Clear cache & reload
              </Button>
            </div>

            {!isChunkError && this.state.error && (
              <details className="mt-4 text-left w-full">
                <summary className="text-sm text-muted-foreground cursor-pointer">
                  Technical details
                </summary>
                <pre className="mt-2 p-2 bg-muted rounded text-xs overflow-auto max-h-32">
                  {this.state.error.message}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
