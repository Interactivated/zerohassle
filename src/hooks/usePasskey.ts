import { useState, useCallback } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

// Local storage key for passkey detection
const PASSKEY_REGISTERED_KEY = "zh-has-passkey";

// Check if WebAuthn is supported
export const isPasskeySupported = (): boolean => {
  return !!(
    window.PublicKeyCredential &&
    typeof window.PublicKeyCredential === "function"
  );
};

// Check if platform authenticator is available (Face ID, Touch ID, Windows Hello)
export const isPlatformAuthenticatorAvailable = async (): Promise<boolean> => {
  if (!isPasskeySupported()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
};

// Check if this device/browser has registered a passkey
export const hasLocalPasskey = (): boolean => {
  return localStorage.getItem(PASSKEY_REGISTERED_KEY) === "true";
};

// Mark that a passkey was registered on this device
export const markPasskeyRegistered = (): void => {
  localStorage.setItem(PASSKEY_REGISTERED_KEY, "true");
};

// Clear the passkey registration flag (e.g., when all passkeys are deleted)
export const clearPasskeyFlag = (): void => {
  localStorage.removeItem(PASSKEY_REGISTERED_KEY);
};

interface UsePasskeyReturn {
  isSupported: boolean;
  isLoading: boolean;
  hasLocalPasskey: boolean;
  registerPasskey: (deviceName?: string) => Promise<boolean>;
  authenticateWithPasskey: () => Promise<boolean>;
  checkPlatformSupport: () => Promise<boolean>;
}

export function usePasskey(): UsePasskeyReturn {
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();
  const isSupported = isPasskeySupported();

  const checkPlatformSupport = useCallback(async () => {
    return isPlatformAuthenticatorAvailable();
  }, []);

  const registerPasskey = useCallback(async (deviceName?: string): Promise<boolean> => {
    if (!isSupported) {
      toast({
        title: "Not Supported",
        description: "Passkeys are not supported on this device/browser.",
        variant: "destructive",
      });
      return false;
    }

    setIsLoading(true);
    try {
      // Get current session
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        toast({
          title: "Not Logged In",
          description: "You must be logged in to register a passkey.",
          variant: "destructive",
        });
        return false;
      }

      // Get registration options from server
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/passkey-register-options`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${sessionData.session.access_token}`,
          },
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to get registration options");
      }

      const options = await response.json();

      // Convert base64 strings to ArrayBuffers
      const publicKeyOptions: PublicKeyCredentialCreationOptions = {
        ...options,
        challenge: Uint8Array.from(atob(options.challenge), c => c.charCodeAt(0)),
        user: {
          ...options.user,
          id: Uint8Array.from(atob(options.user.id), c => c.charCodeAt(0)),
        },
        excludeCredentials: options.excludeCredentials?.map((cred: { id: string; type: PublicKeyCredentialType }) => ({
          ...cred,
          id: Uint8Array.from(atob(cred.id), c => c.charCodeAt(0)),
        })) || [],
      };

      // Create credential
      const credential = await navigator.credentials.create({
        publicKey: publicKeyOptions,
      }) as PublicKeyCredential;

      if (!credential) {
        throw new Error("Failed to create credential");
      }

      const attestationResponse = credential.response as AuthenticatorAttestationResponse;

      // Send credential to server for verification
      const verifyResponse = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/passkey-register-verify`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${sessionData.session.access_token}`,
          },
          body: JSON.stringify({
            credential: {
              id: credential.id,
              rawId: btoa(String.fromCharCode(...new Uint8Array(credential.rawId))),
              type: credential.type,
              response: {
                clientDataJSON: btoa(String.fromCharCode(...new Uint8Array(attestationResponse.clientDataJSON))),
                attestationObject: btoa(String.fromCharCode(...new Uint8Array(attestationResponse.attestationObject))),
                transports: attestationResponse.getTransports?.() || [],
              },
            },
            deviceName,
          }),
        }
      );

      if (!verifyResponse.ok) {
        const error = await verifyResponse.json();
        throw new Error(error.error || "Failed to verify registration");
      }

      toast({
        title: "Passkey Registered",
        description: "You can now sign in using your biometrics.",
      });

      return true;
    } catch (error) {
      console.error("Passkey registration error:", error);
      
      // Handle user cancellation
      if (error instanceof Error && error.name === "NotAllowedError") {
        toast({
          title: "Cancelled",
          description: "Passkey registration was cancelled.",
        });
      } else {
        toast({
          title: "Registration Failed",
          description: getErrorMessage(error, "Failed to register passkey."),
          variant: "destructive",
        });
      }
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [isSupported, toast]);

  const authenticateWithPasskey = useCallback(async (): Promise<boolean> => {
    if (!isSupported) {
      toast({
        title: "Not Supported",
        description: "Passkeys are not supported on this device/browser.",
        variant: "destructive",
      });
      return false;
    }

    setIsLoading(true);
    try {
      // Get authentication options from server (no auth required)
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/passkey-auth-options`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to get authentication options");
      }

      const options = await response.json();

      // Helper to decode base64url to Uint8Array
      const base64urlToUint8Array = (base64url: string): Uint8Array => {
        // Convert base64url to base64
        let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
        // Add padding if needed
        while (base64.length % 4 !== 0) {
          base64 += '=';
        }
        return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      };

      // Convert base64url strings to ArrayBuffers
      const publicKeyOptions: PublicKeyCredentialRequestOptions = {
        ...options,
        challenge: base64urlToUint8Array(options.challenge),
        allowCredentials: options.allowCredentials?.map((cred: { id: string; type: PublicKeyCredentialType }) => ({
          ...cred,
          id: base64urlToUint8Array(cred.id),
        })) || [],
      };

      // Get credential
      const credential = await navigator.credentials.get({
        publicKey: publicKeyOptions,
      }) as PublicKeyCredential;

      if (!credential) {
        throw new Error("No credential returned");
      }

      const assertionResponse = credential.response as AuthenticatorAssertionResponse;

      // Verify credential with server
      const verifyResponse = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/passkey-auth-verify`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            credential: {
              id: credential.id,
              rawId: btoa(String.fromCharCode(...new Uint8Array(credential.rawId))),
              type: credential.type,
              response: {
                clientDataJSON: btoa(String.fromCharCode(...new Uint8Array(assertionResponse.clientDataJSON))),
                authenticatorData: btoa(String.fromCharCode(...new Uint8Array(assertionResponse.authenticatorData))),
                signature: btoa(String.fromCharCode(...new Uint8Array(assertionResponse.signature))),
                userHandle: assertionResponse.userHandle 
                  ? btoa(String.fromCharCode(...new Uint8Array(assertionResponse.userHandle)))
                  : null,
              },
            },
          }),
        }
      );

      if (!verifyResponse.ok) {
        const error = await verifyResponse.json();
        throw new Error(error.error || "Failed to verify authentication");
      }

      const result = await verifyResponse.json();

      // Use the OTP to verify and sign in
      if (result.emailOtp && result.email) {
        const { error: verifyError } = await supabase.auth.verifyOtp({
          email: result.email,
          token: result.emailOtp,
          type: "email",
        });

        if (verifyError) {
          throw new Error("Failed to complete sign in");
        }

        toast({
          title: "Signed In",
          description: "Successfully signed in with passkey.",
        });

        return true;
      }

      throw new Error("Invalid authentication response");
    } catch (error) {
      console.error("Passkey authentication error:", error);
      
      // Handle user cancellation
      if (error instanceof Error && error.name === "NotAllowedError") {
        toast({
          title: "Cancelled",
          description: "Passkey authentication was cancelled.",
        });
      } else if (getErrorMessage(error)?.includes("No credential")) {
        toast({
          title: "No Passkey Found",
          description: "No passkey found for this device. Please sign in with email and password.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Authentication Failed",
          description: getErrorMessage(error, "Failed to authenticate with passkey."),
          variant: "destructive",
        });
      }
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [isSupported, toast]);

  return {
    isSupported,
    isLoading,
    hasLocalPasskey: hasLocalPasskey(),
    registerPasskey,
    authenticateWithPasskey,
    checkPlatformSupport,
  };
}
