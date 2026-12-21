import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PasswordInput } from "@/components/ui/password-input";
import { useToast } from "@/hooks/use-toast";
import { Lock, Shield, AlertTriangle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function ChangePassword() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [isRequired, setIsRequired] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    // Listen for auth state changes - especially PASSWORD_RECOVERY event
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log("Auth event:", event);
      
      if (event === "PASSWORD_RECOVERY") {
        // User clicked the recovery link and token was verified
        setIsRecoveryMode(true);
        setCheckingAccess(false);
        return;
      }
      
      if (event === "SIGNED_IN" && session) {
        // Check if this is from a recovery flow
        const hashParams = new URLSearchParams(window.location.hash.substring(1));
        if (hashParams.get("type") === "recovery") {
          setIsRecoveryMode(true);
          setCheckingAccess(false);
          return;
        }
        
        // Regular signed in - check if password change required for agents
        checkPasswordChangeRequired(session.user.id);
      }
    });

    // Check current session
    checkInitialState();

    return () => subscription.unsubscribe();
  }, []);

  const checkInitialState = async () => {
    // Check URL hash for recovery token (Supabase puts it there)
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const accessToken = hashParams.get("access_token");
    const type = hashParams.get("type");
    const errorDescription = hashParams.get("error_description");
    
    if (errorDescription) {
      setRecoveryError(decodeURIComponent(errorDescription.replace(/\+/g, " ")));
      setCheckingAccess(false);
      return;
    }

    if (accessToken && type === "recovery") {
      // Set the session from the recovery token
      try {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: hashParams.get("refresh_token") || "",
        });
        
        if (error) {
          console.error("Error setting recovery session:", error);
          setRecoveryError(error.message);
          setCheckingAccess(false);
          return;
        }
        
        setIsRecoveryMode(true);
        setCheckingAccess(false);
        // Clear the hash from URL for security
        window.history.replaceState(null, "", window.location.pathname);
        return;
      } catch (err) {
        console.error("Error processing recovery token:", err);
        setRecoveryError(getErrorMessage(err, "Invalid or expired reset link"));
        setCheckingAccess(false);
        return;
      }
    }

    // No recovery token - check if user is logged in and needs password change
    // ProtectedRoute ensures user is authenticated
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await checkPasswordChangeRequired(user.id);
  };

  const checkPasswordChangeRequired = async (userId: string) => {
    // Check if user is a support agent with password change required
    const { data: agentData } = await supabase
      .from("support_agents")
      .select("password_change_required")
      .eq("user_id", userId)
      .eq("password_change_required", true)
      .limit(1);

    if (agentData && agentData.length > 0) {
      setIsRequired(true);
    }
    setCheckingAccess(false);
  };

  const validatePassword = (password: string): string | null => {
    if (password.length < 8) {
      return "Password must be at least 8 characters long";
    }
    if (!/[A-Z]/.test(password)) {
      return "Password must contain at least one uppercase letter";
    }
    if (!/[a-z]/.test(password)) {
      return "Password must contain at least one lowercase letter";
    }
    if (!/[0-9]/.test(password)) {
      return "Password must contain at least one number";
    }
    return null;
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (newPassword !== confirmPassword) {
      toast({
        title: "Passwords don't match",
        description: "Please make sure both passwords are the same",
        variant: "destructive",
      });
      return;
    }

    const validationError = validatePassword(newPassword);
    if (validationError) {
      toast({
        title: "Password requirements not met",
        description: validationError,
        variant: "destructive",
      });
      return;
    }

    setLoading(true);

    try {
      // Update password in Supabase Auth
      const { error: authError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (authError) throw authError;

      // Get current user
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("No user found");

      // Update all support_agents entries for this user to mark password as changed
      const { error: updateError } = await supabase
        .from("support_agents")
        .update({ password_change_required: false })
        .eq("user_id", user.id);

      if (updateError) throw updateError;

      toast({
        title: "Password changed successfully",
        description: isRecoveryMode 
          ? "You can now sign in with your new password" 
          : "You can now access the support dashboard",
      });

      if (isRecoveryMode) {
        // Sign out and redirect to login for password recovery
        await supabase.auth.signOut();
        navigate("/auth");
      } else {
        navigate("/support-dashboard");
      }
    } catch (error) {
      console.error("Error changing password:", error);
      toast({
        title: "Error changing password",
        description: getErrorMessage(error, "Please try again"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = () => {
    // Allow skip only if not required and not in recovery mode
    if (!isRequired && !isRecoveryMode) {
      navigate("/support-dashboard");
    }
  };

  if (checkingAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  }

  // Show error if recovery link is invalid/expired
  if (recoveryError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background via-background to-muted p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
              <AlertTriangle className="h-8 w-8 text-destructive" />
            </div>
            <CardTitle className="text-2xl">Invalid Reset Link</CardTitle>
            <CardDescription>
              {recoveryError}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert className="border-destructive/50 bg-destructive/10">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              <AlertDescription className="text-destructive">
                This password reset link is invalid or has expired. Please request a new one.
              </AlertDescription>
            </Alert>
            <Button
              className="w-full"
              onClick={() => navigate("/auth")}
            >
              Back to Sign In
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      <SEOHead
        title="Change Password - ZeroHassle AI"
        description="Update your account password securely."
        noIndex={true}
      />
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-background via-background to-muted p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
            <Shield className="h-8 w-8 text-primary" />
          </div>
          <CardTitle className="text-2xl">
            {isRecoveryMode ? "Reset Your Password" : "Change Your Password"}
          </CardTitle>
          <CardDescription>
            {isRecoveryMode
              ? "Enter your new password below"
              : isRequired 
                ? "For security, you must change your password before accessing the support dashboard"
                : "Update your password to keep your account secure"
            }
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isRequired && !isRecoveryMode && (
            <Alert className="mb-6 border-amber-500/50 bg-amber-500/10">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <AlertDescription className="text-amber-600 dark:text-amber-400">
                This is a security requirement for first-time login. You cannot skip this step.
              </AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <PasswordInput
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="pl-10"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Confirm Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <PasswordInput
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="pl-10"
                  required
                />
              </div>
            </div>

            <div className="text-xs text-muted-foreground space-y-1">
              <p>Password must:</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li className={newPassword.length >= 8 ? "text-green-500" : ""}>
                  Be at least 8 characters long
                </li>
                <li className={/[A-Z]/.test(newPassword) ? "text-green-500" : ""}>
                  Contain at least one uppercase letter
                </li>
                <li className={/[a-z]/.test(newPassword) ? "text-green-500" : ""}>
                  Contain at least one lowercase letter
                </li>
                <li className={/[0-9]/.test(newPassword) ? "text-green-500" : ""}>
                  Contain at least one number
                </li>
              </ul>
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Updating Password..." : isRecoveryMode ? "Reset Password" : "Change Password"}
            </Button>

            {!isRequired && !isRecoveryMode && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={handleSkip}
              >
                Skip for now
              </Button>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
    </>
  );
}
