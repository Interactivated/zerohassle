import { useEffect, useCallback, useState, useRef } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

// Declare Google Identity Services types
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: GoogleOneTapConfig) => void;
          prompt: (callback?: (notification: PromptMomentNotification) => void) => void;
          renderButton: (parent: HTMLElement, options: GoogleButtonOptions) => void;
          cancel: () => void;
          disableAutoSelect: () => void;
        };
      };
    };
  }
}

interface GoogleOneTapConfig {
  client_id: string;
  callback: (response: CredentialResponse) => void;
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
  context?: "signin" | "signup" | "use";
  itp_support?: boolean;
  use_fedcm_for_prompt?: boolean;
}

interface CredentialResponse {
  credential: string;
  select_by: string;
  clientId?: string;
}

interface PromptMomentNotification {
  isDisplayMoment: () => boolean;
  isDisplayed: () => boolean;
  isNotDisplayed: () => boolean;
  getNotDisplayedReason: () => string;
  isSkippedMoment: () => boolean;
  getSkippedReason: () => string;
  isDismissedMoment: () => boolean;
  getDismissedReason: () => string;
}

interface GoogleButtonOptions {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number | string;
  locale?: string;
}

interface UseGoogleOneTapOptions {
  clientId: string;
  autoPrompt?: boolean;
  onSuccess?: (isNewUser: boolean) => void;
  onError?: (error: string) => void;
}

export const useGoogleOneTap = (options: UseGoogleOneTapOptions) => {
  const { clientId, autoPrompt = false, onSuccess, onError } = options;
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isScriptLoaded, setIsScriptLoaded] = useState(false);
  const initializedRef = useRef(false);
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);

  // Clear stale auth data before sign-in to prevent conflicts
  const clearStaleAuthData = useCallback(() => {
    if (typeof window === 'undefined') return;
    
    // Clear Supabase-related localStorage items
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('sb-') || key.includes('supabase'))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(key => localStorage.removeItem(key));
    
    // Also clear sessionStorage
    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key && (key.startsWith('sb-') || key.includes('supabase'))) {
        sessionKeysToRemove.push(key);
      }
    }
    sessionKeysToRemove.forEach(key => sessionStorage.removeItem(key));
    
    console.log('[GoogleOneTap] Cleared stale auth data before sign-in');
  }, []);

  // Handle the credential response from Google
  const handleCredentialResponse = useCallback(async (response: CredentialResponse) => {
    setIsLoading(true);
    try {
      const idToken = response.credential;
      
      // Clear any stale session data BEFORE signing in to prevent conflicts
      clearStaleAuthData();
      
      // Small delay to ensure storage is cleared
      await new Promise(resolve => setTimeout(resolve, 50));
      
      // Use Supabase's signInWithIdToken
      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: idToken,
      });

      if (error) {
        console.error("[GoogleOneTap] Sign-in error:", error);
        toast({
          title: "Sign-in failed",
          description: error.message,
          variant: "destructive",
        });
        onError?.(error.message);
        return;
      }

      // Detect if this is a new user registration by comparing created_at with last_sign_in_at
      // For new users, these timestamps will be within a few seconds of each other
      const user = data.user;
      let isNewUser = false;
      if (user?.created_at && user?.last_sign_in_at) {
        const createdAt = new Date(user.created_at).getTime();
        const lastSignIn = new Date(user.last_sign_in_at).getTime();
        // If created within 10 seconds of last sign in, it's a new registration
        isNewUser = Math.abs(lastSignIn - createdAt) < 10000;
      }

      console.log("[GoogleOneTap] Sign-in successful:", data.user?.email, "isNewUser:", isNewUser);
      
      // Wait for session to be fully established before triggering success callback
      // This prevents race conditions where queries run before session is ready
      await new Promise(resolve => setTimeout(resolve, 100));
      
      toast({
        title: isNewUser ? "Account Created" : "Welcome Back",
        description: isNewUser ? "Successfully registered with Google" : "Signed in successfully",
      });
      onSuccess?.(isNewUser);
    } catch (err) {
      console.error("[GoogleOneTap] Error:", err);
      toast({
        title: "Error",
        description: getErrorMessage(err, "Failed to sign in with Google"),
        variant: "destructive",
      });
      onError?.(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [toast, onSuccess, onError, clearStaleAuthData]);

  // Load the Google Identity Services script
  useEffect(() => {
    if (!clientId) return;

    // Check if script already exists
    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      setIsScriptLoaded(true);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      setIsScriptLoaded(true);
    };
    script.onerror = () => {
      console.error("[GoogleOneTap] Failed to load GIS script");
      onError?.("Failed to load Google sign-in");
    };
    document.head.appendChild(script);

    return () => {
      // Don't remove script on cleanup as it might be used elsewhere
    };
  }, [clientId, onError]);

  // Initialize Google Identity Services when script loads
  useEffect(() => {
    if (!isScriptLoaded || !window.google || !clientId || initializedRef.current) return;

    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
        context: "signin",
        itp_support: true,
        use_fedcm_for_prompt: true,
      });
      
      initializedRef.current = true;
      console.log("[GoogleOneTap] Initialized successfully");

      // Show auto-prompt if enabled
      if (autoPrompt) {
        window.google.accounts.id.prompt((notification) => {
          if (notification.isNotDisplayed()) {
            console.log("[GoogleOneTap] Prompt not displayed:", notification.getNotDisplayedReason());
          } else if (notification.isSkippedMoment()) {
            console.log("[GoogleOneTap] Prompt skipped:", notification.getSkippedReason());
          } else if (notification.isDismissedMoment()) {
            console.log("[GoogleOneTap] Prompt dismissed:", notification.getDismissedReason());
          }
        });
      }
    } catch (err) {
      console.error("[GoogleOneTap] Initialization error:", err);
    }
  }, [isScriptLoaded, clientId, handleCredentialResponse, autoPrompt]);

  // Render the Google Sign-In button
  const renderButton = useCallback((containerElement: HTMLElement | null, options?: GoogleButtonOptions) => {
    if (!containerElement || !isScriptLoaded || !window.google || !clientId) {
      return;
    }

    try {
      // Re-initialize if needed
      if (!initializedRef.current) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleCredentialResponse,
          auto_select: false,
          cancel_on_tap_outside: true,
          context: "signin",
          itp_support: true,
        });
        initializedRef.current = true;
      }

      window.google.accounts.id.renderButton(containerElement, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "rectangular",
        width: "100%",
        ...options,
      });
    } catch (err) {
      console.error("[GoogleOneTap] Button render error:", err);
    }
  }, [isScriptLoaded, clientId, handleCredentialResponse]);

  // Trigger the One Tap prompt manually
  const showPrompt = useCallback(() => {
    if (!isScriptLoaded || !window.google) {
      console.warn("[GoogleOneTap] Script not loaded yet");
      return;
    }

    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed()) {
        console.log("[GoogleOneTap] Prompt not displayed:", notification.getNotDisplayedReason());
      }
    });
  }, [isScriptLoaded]);

  // Cancel the One Tap prompt
  const cancelPrompt = useCallback(() => {
    if (window.google) {
      window.google.accounts.id.cancel();
    }
  }, []);

  return {
    isLoading,
    isReady: isScriptLoaded && !!window.google,
    renderButton,
    showPrompt,
    cancelPrompt,
  };
};
