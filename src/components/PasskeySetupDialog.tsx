import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Fingerprint, Loader2, Shield, CheckCircle2 } from "lucide-react";
import { usePasskey, isPlatformAuthenticatorAvailable } from "@/hooks/usePasskey";

interface PasskeySetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function PasskeySetupDialog({ open, onOpenChange, onSuccess }: PasskeySetupDialogProps) {
  const { registerPasskey, isLoading } = usePasskey();
  const [platformSupported, setPlatformSupported] = useState(false);
  const [setupComplete, setSetupComplete] = useState(false);

  useEffect(() => {
    if (open) {
      isPlatformAuthenticatorAvailable().then(setPlatformSupported);
    }
  }, [open]);

  const handleSetup = async () => {
    const success = await registerPasskey();
    if (success) {
      // Mark that this device has a passkey registered
      localStorage.setItem("zh-has-passkey", "true");
      setSetupComplete(true);
      onSuccess?.();
    }
  };

  const handleSkip = () => {
    onOpenChange(false);
    setSetupComplete(false);
  };

  const handleDone = () => {
    onOpenChange(false);
    setSetupComplete(false);
  };

  if (setupComplete) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30">
              <CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400" />
            </div>
            <DialogTitle className="text-center">Passkey Registered!</DialogTitle>
            <DialogDescription className="text-center">
              You can now sign in instantly using your biometrics. No password needed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="sm:justify-center">
            <Button onClick={handleDone} className="gap-2">
              Continue to Dashboard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <Fingerprint className="h-6 w-6 text-primary" />
          </div>
          <DialogTitle className="text-center">Enable Quick Sign In</DialogTitle>
          <DialogDescription className="text-center">
            Set up a passkey to sign in instantly with your fingerprint or face recognition. 
            It's faster and more secure than passwords.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-4">
          <div className="flex items-start gap-3 text-sm">
            <Shield className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">More secure than passwords</p>
              <p className="text-muted-foreground">Passkeys can't be phished or stolen</p>
            </div>
          </div>
          <div className="flex items-start gap-3 text-sm">
            <Fingerprint className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Sign in with biometrics</p>
              <p className="text-muted-foreground">Use Face ID, Touch ID, or Windows Hello</p>
            </div>
          </div>
        </div>

        {!platformSupported && (
          <p className="text-sm text-muted-foreground text-center py-2">
            Your device doesn't support biometric authentication. You can set this up later on a compatible device.
          </p>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button
            onClick={handleSetup}
            disabled={isLoading || !platformSupported}
            className="w-full gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Setting up...
              </>
            ) : (
              <>
                <Fingerprint className="h-4 w-4" />
                Set Up Passkey
              </>
            )}
          </Button>
          <Button
            variant="ghost"
            onClick={handleSkip}
            disabled={isLoading}
            className="w-full"
          >
            Maybe Later
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
