import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Fingerprint, Loader2, Trash2, Smartphone, Monitor, Laptop } from "lucide-react";
import { usePasskey, isPasskeySupported, isPlatformAuthenticatorAvailable, markPasskeyRegistered, clearPasskeyFlag } from "@/hooks/usePasskey";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface Passkey {
  id: string;
  device_name: string | null;
  created_at: string;
  last_used_at: string | null;
}

export function PasskeyManagement() {
  const { toast } = useToast();
  const { registerPasskey, isLoading: registering } = usePasskey();
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [platformSupported, setPlatformSupported] = useState(false);

  const passkeySupported = isPasskeySupported();

  useEffect(() => {
    fetchPasskeys();
    checkPlatformSupport();
  }, []);

  const checkPlatformSupport = async () => {
    const supported = await isPlatformAuthenticatorAvailable();
    setPlatformSupported(supported);
  };

  const fetchPasskeys = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from("user_passkeys")
        .select("id, device_name, created_at, last_used_at")
        .eq("user_id", session.user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setPasskeys(data || []);
    } catch (error) {
      console.error("Error fetching passkeys:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    const success = await registerPasskey();
    if (success) {
      // Mark that this device has a passkey
      markPasskeyRegistered();
      fetchPasskeys();
    }
  };

  const handleDelete = async (passkeyId: string) => {
    setDeleting(passkeyId);
    try {
      const { error } = await supabase
        .from("user_passkeys")
        .delete()
        .eq("id", passkeyId);

      if (error) throw error;

      const updatedPasskeys = passkeys.filter((p) => p.id !== passkeyId);
      setPasskeys(updatedPasskeys);
      
      // If no passkeys remain, clear the local flag
      if (updatedPasskeys.length === 0) {
        clearPasskeyFlag();
      }
      
      toast({
        title: "Passkey Removed",
        description: "The passkey has been deleted from your account.",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to delete passkey"),
        variant: "destructive",
      });
    } finally {
      setDeleting(null);
    }
  };

  const getDeviceIcon = (deviceName: string | null) => {
    const name = (deviceName || "").toLowerCase();
    if (name.includes("iphone") || name.includes("android")) {
      return <Smartphone className="h-4 w-4" />;
    }
    if (name.includes("mac") || name.includes("windows") || name.includes("linux")) {
      return <Monitor className="h-4 w-4" />;
    }
    return <Laptop className="h-4 w-4" />;
  };

  if (!passkeySupported) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Fingerprint className="h-5 w-5 text-primary" />
            Passkeys
          </CardTitle>
          <CardDescription>
            Passkeys are not supported on this device or browser.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Fingerprint className="h-5 w-5 text-primary" />
          Passkeys
        </CardTitle>
        <CardDescription>
          Sign in faster and more securely using your device's biometrics (Face ID, Touch ID, Windows Hello)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {passkeys.length > 0 ? (
              <div className="space-y-3">
                {passkeys.map((passkey) => (
                  <div
                    key={passkey.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                  >
                    <div className="flex items-center gap-3">
                      {getDeviceIcon(passkey.device_name)}
                      <div>
                        <p className="font-medium text-sm">
                          {passkey.device_name || "Unknown Device"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Added {new Date(passkey.created_at).toLocaleDateString()}
                          {passkey.last_used_at && (
                            <> · Last used {new Date(passkey.last_used_at).toLocaleDateString()}</>
                          )}
                        </p>
                      </div>
                    </div>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          disabled={deleting === passkey.id}
                        >
                          {deleting === passkey.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Remove Passkey?</AlertDialogTitle>
                          <AlertDialogDescription>
                            You won't be able to sign in with this passkey anymore. You can always add a new one.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => handleDelete(passkey.id)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Remove
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No passkeys registered yet. Add one to sign in faster!
              </p>
            )}

            <Button
              onClick={handleRegister}
              disabled={registering || !platformSupported}
              className="gap-2"
            >
              {registering ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Setting up...
                </>
              ) : (
                <>
                  <Fingerprint className="h-4 w-4" />
                  Add Passkey
                </>
              )}
            </Button>

            {!platformSupported && (
              <p className="text-xs text-muted-foreground">
                Your device doesn't support platform authentication (Face ID, Touch ID, Windows Hello).
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
