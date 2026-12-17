import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePWAInstall } from "@/hooks/usePWAInstall";
import { Download, CheckCircle2, Share, Plus, MoreVertical, Smartphone } from "lucide-react";

export function PWAInstallPrompt() {
  const { canInstall, isInstalled, isIOS, isStandalone, promptInstall, wasDismissed } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }

    if (canInstall) {
      setInstalling(true);
      await promptInstall();
      setInstalling(false);
    }
  };

  // Already installed or running as standalone PWA
  if (isInstalled || isStandalone) {
    return (
      <div className="space-y-3 pt-4 border-t">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-green-500" />
          <Label>App Installed</Label>
        </div>
        <p className="text-xs text-muted-foreground">
          You're using the Support Dashboard as an installed app. Enjoy the native experience!
        </p>
      </div>
    );
  }

  // Determine button state and text
  const getButtonState = () => {
    if (installing) {
      return { text: "Installing...", disabled: true };
    }
    if (isIOS) {
      return { text: "How to Install", disabled: false };
    }
    if (canInstall) {
      return { text: "Install Now", disabled: false };
    }
    if (wasDismissed) {
      return { text: "Install Later", disabled: true };
    }
    // Browser doesn't support install prompt or criteria not met
    return { text: "Install", disabled: true };
  };

  const buttonState = getButtonState();

  return (
    <>
      <div className="space-y-3 pt-4 border-t">
        <div className="flex items-center gap-2">
          <Download className="h-4 w-4" />
          <Label>Install as App</Label>
          {canInstall && (
            <Badge variant="secondary" className="text-xs bg-green-500/10 text-green-600">
              Available
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Install the Support Dashboard on your device for quick access and push notifications.
        </p>
        
        {/* Install Button */}
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={handleInstallClick}
          disabled={buttonState.disabled}
        >
          <Smartphone className="h-4 w-4 mr-2" />
          {buttonState.text}
        </Button>

        {/* Fallback instructions for unsupported browsers */}
        {!canInstall && !isIOS && !wasDismissed && (
          <p className="text-xs text-muted-foreground italic">
            On mobile Chrome/Edge: tap the menu (⋮) → "Install app" or "Add to Home Screen"
          </p>
        )}
      </div>

      {/* iOS Installation Guide Dialog */}
      <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download className="h-5 w-5" />
              Install on iPhone/iPad
            </DialogTitle>
            <DialogDescription>
              iOS requires a few manual steps to install this app
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {/* Step 1 */}
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm">
                1
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium">Tap the Share button</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Look for the <Share className="inline h-3 w-3 mx-1" /> icon at the bottom of Safari
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm">
                2
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium">Scroll and find "Add to Home Screen"</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Tap the <Plus className="inline h-3 w-3 mx-1" /> Add to Home Screen option
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm">
                3
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium">Tap "Add" to confirm</p>
                <p className="text-xs text-muted-foreground mt-1">
                  The app will appear on your home screen like a native app
                </p>
              </div>
            </div>
          </div>

          <div className="bg-muted/50 rounded-lg p-3">
            <p className="text-xs text-muted-foreground">
              <strong>Note:</strong> Make sure you're using Safari. Other browsers on iOS don't support installing web apps.
            </p>
          </div>

          <Button onClick={() => setShowIOSGuide(false)} className="w-full mt-2">
            Got it!
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
