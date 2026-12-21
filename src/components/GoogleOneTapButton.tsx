import { useEffect, useRef, useState } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useGoogleOneTap } from "@/hooks/useGoogleOneTap";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface GoogleOneTapButtonProps {
  onSuccess?: (isNewUser: boolean) => void;
  onError?: (error: string) => void;
  disabled?: boolean;
  mode?: "signin" | "signup";
}

export const GoogleOneTapButton = ({
  onSuccess,
  onError,
  disabled = false,
  mode = "signin",
}: GoogleOneTapButtonProps) => {
  const [clientId, setClientId] = useState<string | null>(null);
  const [fetchingClientId, setFetchingClientId] = useState(true);
  const buttonContainerRef = useRef<HTMLDivElement>(null);

  // Fetch client ID from edge function
  useEffect(() => {
    const fetchClientId = async () => {
      try {
        const response = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-google-client-id`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            },
          }
        );

        if (!response.ok) {
          const data = await response.json();
          console.error("[GoogleOneTapButton] Failed to fetch client ID:", data.error);
          setFetchingClientId(false);
          return;
        }

        const data = await response.json();
        setClientId(data.clientId);
      } catch (err) {
        console.error("[GoogleOneTapButton] Error fetching client ID:", err);
      } finally {
        setFetchingClientId(false);
      }
    };

    fetchClientId();
  }, []);

  const { isLoading, isReady, renderButton } = useGoogleOneTap({
    clientId: clientId || "",
    autoPrompt: false,
    onSuccess,
    onError,
  });

  // Render the native Google button when ready
  useEffect(() => {
    if (isReady && buttonContainerRef.current && clientId) {
      renderButton(buttonContainerRef.current, {
        text: mode === "signup" ? "signup_with" : "signin_with",
        theme: "outline",
        size: "large",
        shape: "rectangular",
        width: buttonContainerRef.current.offsetWidth,
      });
    }
  }, [isReady, clientId, renderButton, mode]);

  // Show loading state while fetching client ID
  if (fetchingClientId) {
    return (
      <Button type="button" variant="outline" className="w-full" disabled>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading...
      </Button>
    );
  }

  // If no client ID, fall back to the original OAuth method
  if (!clientId) {
    return (
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={disabled || isLoading}
        onClick={async () => {
          try {
            const { error } = await supabase.auth.signInWithOAuth({
              provider: "google",
              options: {
                redirectTo: `${window.location.origin}/auth`,
                queryParams: { prompt: "select_account" },
              },
            });
            if (error) throw error;
          } catch (error) {
            onError?.(getErrorMessage(error));
          }
        }}
      >
        <GoogleIcon />
        {mode === "signup" ? "Sign up with Google" : "Log in with Google"}
      </Button>
    );
  }

  // Show loading state
  if (isLoading) {
    return (
      <Button type="button" variant="outline" className="w-full" disabled>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Signing in...
      </Button>
    );
  }

  // Render the native Google button container
  return (
    <div className="w-full">
      <div
        ref={buttonContainerRef}
        className="w-full flex justify-center [&>div]:w-full [&_iframe]:!w-full"
        style={{ minHeight: 40 }}
      />
      {/* Fallback button while Google button renders */}
      {!isReady && (
        <Button type="button" variant="outline" className="w-full" disabled>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading Google Sign-In...
        </Button>
      )}
    </div>
  );
};

const GoogleIcon = () => (
  <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      fill="#EA4335"
    />
  </svg>
);
