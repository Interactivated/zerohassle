import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuthSession } from "@/hooks/useAuthSession";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Mail, CheckCircle2, AlertCircle, RefreshCw, Trash2, Fingerprint } from "lucide-react";
import { ZeroHassleLogo } from "@/components/ZeroHassleLogo";
import { z } from "zod";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { clearAuthCacheAndReload, reloadPage, clearAuthDataOnly } from "@/utils/authRecovery";
import { Checkbox } from "@/components/ui/checkbox";
import { SEOHead } from "@/components/SEOHead";
import { usePasskey, isPasskeySupported, hasLocalPasskey } from "@/hooks/usePasskey";
import { PasskeySetupDialog } from "@/components/PasskeySetupDialog";
import { GoogleOneTapButton } from "@/components/GoogleOneTapButton";

const Auth = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const isRegisterMode = searchParams.get("mode") === "register";
  
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [showVerificationPrompt, setShowVerificationPrompt] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [showSessionRecovery, setShowSessionRecovery] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [showPasskeySetup, setShowPasskeySetup] = useState(false);
  const [pendingRedirectUserId, setPendingRedirectUserId] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState(() => {
    // Default to true, but check localStorage for user preference
    const saved = localStorage.getItem('zh-remember-me');
    return saved !== null ? saved === 'true' : true;
  });
  const navigate = useNavigate();
  const { toast } = useToast();
  
  // Use centralized auth session - no duplicate listeners
  const { session, user, isLoading: authLoading, isInitialized } = useAuthSession();
  
  // Passkey hook
  const { isLoading: passkeyLoading, authenticateWithPasskey, hasLocalPasskey: deviceHasPasskey } = usePasskey();
  const passkeySupported = isPasskeySupported();
  
  // Show passkey button only if device has a passkey registered OR if we want to show for all
  const showPasskeyButton = passkeySupported && hasLocalPasskey();

  const switchMode = (register: boolean) => {
    if (register) {
      setSearchParams({ mode: "register" });
    } else {
      setSearchParams({});
    }
    // Reset form state when switching
    setShowVerificationPrompt(false);
  };

  const checkSupportAgentAndRedirect = async (userId: string) => {
    if (redirecting) return; // Prevent multiple redirects
    setRedirecting(true);
    
    // Check for stored post-login redirect URL (from deep links like ?tab=subscription)
    const storedRedirect = sessionStorage.getItem('zh-post-login-redirect');
    sessionStorage.removeItem('zh-post-login-redirect');
    
    try {
      // Check if user is a support agent with a 3s timeout
      const agentPromise = supabase
        .from("support_agents")
        .select("password_change_required")
        .eq("user_id", userId)
        .limit(1);
      
      const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: new Error("Timeout") }), 3000)
      );
      
      const { data: agentData, error } = await Promise.race([agentPromise, timeoutPromise]);

      if (error) {
        console.warn('[Auth] Agent check failed/timed out, defaulting to widget:', error.message);
        navigate(storedRedirect || "/widget");
        return;
      }

      if (agentData && agentData.length > 0) {
        // User is a support agent
        if (agentData[0].password_change_required) {
          navigate("/change-password");
        } else {
          navigate("/support-dashboard");
        }
      } else {
        // Regular user - use stored redirect or default to widget dashboard
        navigate(storedRedirect || "/widget");
      }
    } catch (error) {
      console.error('[Auth] Error checking support agent:', error);
      // Always navigate on error - don't leave user stuck
      navigate(storedRedirect || "/widget");
    }
  };

  // React to session changes from the global provider
  useEffect(() => {
    if (!isInitialized || redirecting) return;
    
    if (user) {
      // If passkey setup is showing, wait for it to complete before redirecting
      if (showPasskeySetup) {
        setPendingRedirectUserId(user.id);
        return;
      }
      
      // Defer to avoid race conditions
      setTimeout(() => {
        checkSupportAgentAndRedirect(user.id);
      }, 0);
    }
  }, [user, isInitialized, redirecting, showPasskeySetup]);

  // Timer to show recovery options if session check takes too long
  useEffect(() => {
    if (!isInitialized || authLoading) {
      const timer = setTimeout(() => {
        setShowSessionRecovery(true);
      }, 3000); // Show recovery after 3 seconds (faster feedback)
      return () => clearTimeout(timer);
    } else {
      setShowSessionRecovery(false);
    }
  }, [isInitialized, authLoading]);

  // Proactive cleanup: If we're on the auth page and there's no valid session,
  // clear any stale tokens that might cause "bad_jwt" errors
  useEffect(() => {
    if (isInitialized && !user) {
      // We're on login page with no valid session - ensure no stale tokens remain
      const cleanupStaleTokens = async () => {
        // Check if there are any sb- keys in localStorage that might be stale
        let hasStaleTokens = false;
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('sb-') && key.includes('auth-token')) {
            hasStaleTokens = true;
            break;
          }
        }
        
        if (hasStaleTokens) {
          console.log('[Auth] Found stale auth tokens with no valid session, clearing...');
          await clearAuthDataOnly();
        }
      };
      
      cleanupStaleTokens();
    }
  }, [isInitialized, user]);

  // Show loading while auth is initializing
  if (!isInitialized || authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Checking your session...</span>
          </div>

          {showSessionRecovery && (
            <div className="mt-6 flex flex-col items-center gap-4 p-4 rounded-lg border bg-card max-w-sm">
              <p className="text-sm text-muted-foreground text-center">
                Taking longer than expected? This can happen with PWA/browser session mismatches.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 w-full">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={reloadPage}
                  className="gap-2 flex-1"
                >
                  <RefreshCw className="h-4 w-4" />
                  Reload
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={clearAuthCacheAndReload}
                  className="gap-2 flex-1"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear session
                </Button>
              </div>
              <p className="text-xs text-muted-foreground text-center">
                "Clear session" will log you out and fix stuck states.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }
  
  // Show loading while redirecting
  if (redirecting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Redirecting...</span>
        </div>
      </div>
    );
  }

  // Helper function to send welcome email (non-blocking)
  // The backend only sends it to the signed-in account's own address, so it
  // needs the new session; without one (email not confirmed yet) it is skipped.
  const sendWelcomeEmail = async (userEmail: string, userName?: string, accessToken?: string | null) => {
    try {
      const token = accessToken ?? (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) return;
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-welcome-email`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Authorization": `Bearer ${token}`,
          },
          body: JSON.stringify({ email: userEmail, name: userName }),
        }
      );
      if (!response.ok) {
        const data = await response.json();
        console.error("[Auth] Welcome email failed:", data.error);
      } else {
        console.log("[Auth] Welcome email sent successfully");
      }
    } catch (err) {
      console.error("[Auth] Welcome email error:", err);
    }
  };

  // Record consent in database
  const recordConsent = async (userId: string, consentType: string, consented: boolean) => {
    try {
      await supabase.from('consent_records').insert({
        user_id: userId,
        consent_type: consentType,
        version: '1.0',
        consented,
        ip_address: null, // Could be fetched if needed
        user_agent: navigator.userAgent,
      });
    } catch (err) {
      console.error('[Auth] Failed to record consent:', err);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!termsAccepted) {
      toast({
        title: "Terms Required",
        description: "You must accept the Terms of Service and Privacy Policy to create an account.",
        variant: "destructive",
      });
      return;
    }
    
    setLoading(true);
    try {
      const schema = z.object({ email: z.string().email(), password: z.string().min(6) });
      const parsed = schema.safeParse({ email, password });
      if (!parsed.success) throw new Error("Enter a valid email and a password of at least 6 characters.");

      // Regular signups go to widget, support agents will be redirected by checkSupportAgentAndRedirect
      const redirectUrl = `${window.location.origin}/auth`;
      const { data: signUpData, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirectUrl },
      });
      if (error) throw error;

      // Record consent (non-blocking)
      if (signUpData.user?.id) {
        recordConsent(signUpData.user.id, 'terms_privacy', true);
        recordConsent(signUpData.user.id, 'marketing', marketingConsent);
      }

      // Send welcome email (non-blocking - don't await)
      sendWelcomeEmail(email, undefined, signUpData.session?.access_token);

      // Check if we should offer passkey setup (platform must support it)
      const platformSupported = await import("@/hooks/usePasskey").then(
        m => m.isPlatformAuthenticatorAvailable()
      );
      
      if (platformSupported && signUpData.user) {
        // Show passkey setup dialog
        setShowPasskeySetup(true);
        setPendingRedirectUserId(signUpData.user.id);
      }

      setShowVerificationPrompt(true);
      toast({
        title: "Account created",
        description: "Check your email to confirm, then log in.",
      });
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const schema = z.object({ email: z.string().email(), password: z.string().min(6) });
      const parsed = schema.safeParse({ email, password });
      if (!parsed.success) throw new Error("Enter a valid email and a password of at least 6 characters.");

      // Save remember me preference
      localStorage.setItem('zh-remember-me', String(rememberMe));
      
      // If not remembering, set a flag to clear session on browser close
      if (!rememberMe) {
        sessionStorage.setItem('zh-session-only', 'true');
      } else {
        sessionStorage.removeItem('zh-session-only');
      }

      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        // Check if error is about email not confirmed
        if (error.message.toLowerCase().includes("email not confirmed")) {
          setShowVerificationPrompt(true);
        }
        throw error;
      }

      toast({
        title: "Success",
        description: "Logged in successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Google One Tap handlers
  const handleGoogleSuccess = async (isNewUser: boolean) => {
    if (isNewUser) {
      // Send welcome email for new users (non-blocking)
      const currentUser = (await supabase.auth.getUser()).data.user;
      if (currentUser?.email) {
        sendWelcomeEmail(currentUser.email, currentUser.user_metadata?.full_name);
      }
    }
    // Session will be updated by auth listener, which triggers redirect
  };

  const handleGoogleError = (error: string) => {
    toast({
      title: "Google Sign-In Failed",
      description: error,
      variant: "destructive",
    });
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const schema = z.object({ email: z.string().email() });
      const parsed = schema.safeParse({ email });
      if (!parsed.success) throw new Error("Please enter a valid email address.");

      // Use custom edge function to send email via Resend
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-password-reset`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({
            email,
            redirectUrl: `${window.location.origin}/change-password`,
          }),
        }
      );

      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || "Failed to send reset email");
      }

      setResetEmailSent(true);
      toast({
        title: "Password reset email sent",
        description: "Check your email for a link to reset your password.",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingVerification(true);
    try {
      const schema = z.object({ email: z.string().email() });
      const parsed = schema.safeParse({ email });
      if (!parsed.success) throw new Error("Please enter a valid email address.");

      const { error } = await supabase.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/auth`,
        },
      });

      if (error) throw error;

      toast({
        title: "Verification email sent",
        description: "Check your email for the verification link.",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setResendingVerification(false);
    }
  };

  // Forgot Password View
  if (showForgotPassword) {
    return (
      <>
        <SEOHead
          title="Reset Password - ZeroHassle AI"
          description="Reset your ZeroHassle AI password. Enter your email to receive a secure password reset link."
          canonicalUrl="https://zerohassle.dev/auth"
          noIndex={true}
        />
        <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center space-y-2">
            <div className="flex justify-center">
              <ZeroHassleLogo size="xlarge" />
            </div>
            <div>
              <CardTitle className="text-2xl">Reset Password</CardTitle>
              <CardDescription>Enter your email to receive a password reset link</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {resetEmailSent ? (
              <div className="space-y-4">
                <Alert className="border-green-500/50 bg-green-500/10">
                  <CheckCircle2 className="h-4 w-4 text-green-500" />
                  <AlertDescription className="text-green-700 dark:text-green-400">
                    Password reset email sent! Check your inbox for a link to reset your password.
                  </AlertDescription>
                </Alert>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setShowForgotPassword(false);
                    setResetEmailSent(false);
                  }}
                >
                  Back to Sign In
                </Button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input
                    id="reset-email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  <Mail className="mr-2 h-4 w-4" />
                  Send Reset Link
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => setShowForgotPassword(false)}
                >
                  Back to Sign In
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
      </>
    );
  }

  // Handle passkey setup dialog close
  const handlePasskeySetupClose = (open: boolean) => {
    if (!open) {
      setShowPasskeySetup(false);
      // If user completes or skips passkey setup, proceed with redirect
      if (pendingRedirectUserId) {
        checkSupportAgentAndRedirect(pendingRedirectUserId);
        setPendingRedirectUserId(null);
      }
    }
  };

  // Register Mode View
  if (isRegisterMode) {
    return (
      <>
        <SEOHead
          title="Sign Up - ZeroHassle AI"
          description="Create your free ZeroHassle AI account. Start building AI-powered customer support in minutes."
          canonicalUrl="https://zerohassle.dev/auth?mode=register"
          noIndex={true}
        />
        {/* Passkey Setup Dialog */}
        <PasskeySetupDialog
          open={showPasskeySetup}
          onOpenChange={handlePasskeySetupClose}
          onSuccess={() => {
            // Passkey registered successfully, dialog will close and redirect
          }}
        />
        <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center space-y-2">
            <div className="flex justify-center">
              <ZeroHassleLogo size="xlarge" />
            </div>
            <div>
              <CardTitle className="text-2xl">Create Your Account</CardTitle>
              <CardDescription>Start your 30-day free trial today - no credit card required</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* Email Verification Prompt */}
              {showVerificationPrompt && (
                <Alert className="border-amber-500/50 bg-amber-500/10">
                  <AlertCircle className="h-4 w-4 text-amber-500" />
                  <AlertDescription className="text-amber-700 dark:text-amber-400">
                    <div className="flex flex-col gap-2">
                      <span>Please verify your email address to continue.</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleResendVerification}
                        disabled={resendingVerification}
                        className="w-fit"
                      >
                        {resendingVerification && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                        <Mail className="mr-2 h-3 w-3" />
                        Resend Verification Email
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}

              <GoogleOneTapButton
                mode="signup"
                onSuccess={handleGoogleSuccess}
                onError={handleGoogleError}
                disabled={loading}
              />

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <Separator />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or register with email</span>
                </div>
              </div>

              <form onSubmit={handleSignUp} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <PasswordInput
                    id="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                  />
                  <p className="text-xs text-muted-foreground">Must be at least 6 characters</p>
                </div>
                
                {/* GDPR Consent Checkboxes */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="terms"
                      checked={termsAccepted}
                      onCheckedChange={(checked) => setTermsAccepted(checked === true)}
                    />
                    <label
                      htmlFor="terms"
                      className="text-sm leading-tight cursor-pointer"
                    >
                      I agree to the{" "}
                      <Link to="/terms" className="text-primary hover:underline" target="_blank">
                        Terms of Service
                      </Link>{" "}
                      and{" "}
                      <Link to="/privacy" className="text-primary hover:underline" target="_blank">
                        Privacy Policy
                      </Link>
                      <span className="text-destructive">*</span>
                    </label>
                  </div>
                  <div className="flex items-start space-x-2">
                    <Checkbox
                      id="marketing"
                      checked={marketingConsent}
                      onCheckedChange={(checked) => setMarketingConsent(checked === true)}
                    />
                    <label
                      htmlFor="marketing"
                      className="text-sm text-muted-foreground leading-tight cursor-pointer"
                    >
                      I'd like to receive product updates and marketing communications (optional)
                    </label>
                  </div>
                </div>
                
                <Button type="submit" className="w-full" disabled={loading || !termsAccepted}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Create Account
                </Button>
                {!termsAccepted && (
                  <p className="text-xs text-muted-foreground text-center">
                    Accept the Terms & Privacy Policy to create an account
                  </p>
                )}
              </form>

              <div className="text-center text-sm text-muted-foreground">
                Already have an account?{" "}
                <Button
                  type="button"
                  variant="link"
                  className="p-0 h-auto font-normal text-primary hover:underline"
                  onClick={() => switchMode(false)}
                >
                  Sign in
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      </>
    );
  }

  // Login Mode View (default)
  return (
    <>
      <SEOHead
        title="Sign In - ZeroHassle AI"
        description="Sign in to your ZeroHassle AI account. Access your AI-powered customer support dashboard."
        canonicalUrl="https://zerohassle.dev/auth"
        noIndex={true}
      />
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-2">
          <div className="flex justify-center">
            <ZeroHassleLogo size="xlarge" />
          </div>
          <div>
            <CardTitle className="text-2xl">Welcome Back</CardTitle>
            <CardDescription>Sign in to your account</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {/* Email Verification Prompt */}
            {showVerificationPrompt && (
              <Alert className="border-amber-500/50 bg-amber-500/10">
                <AlertCircle className="h-4 w-4 text-amber-500" />
                <AlertDescription className="text-amber-700 dark:text-amber-400">
                  <div className="flex flex-col gap-2">
                    <span>Please verify your email address to continue.</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleResendVerification}
                      disabled={resendingVerification}
                      className="w-fit"
                    >
                      {resendingVerification && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                      <Mail className="mr-2 h-3 w-3" />
                      Resend Verification Email
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {/* Passkey Sign In - Only show if device has a registered passkey */}
            {showPasskeyButton && (
              <Button 
                type="button" 
                variant="outline" 
                className="w-full" 
                disabled={loading || passkeyLoading}
                onClick={async () => {
                  const success = await authenticateWithPasskey();
                  if (success) {
                    // Session will be updated by auth listener
                  }
                }}
              >
                {passkeyLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Fingerprint className="mr-2 h-4 w-4" />
                )}
                Sign in with Passkey
              </Button>
            )}

            <GoogleOneTapButton
              mode="signin"
              onSuccess={handleGoogleSuccess}
              onError={handleGoogleError}
              disabled={loading}
            />

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <Separator />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">Or continue with email</span>
              </div>
            </div>

            <form onSubmit={handleAuth} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Button
                    type="button"
                    variant="link"
                    className="px-0 h-auto font-normal text-xs text-muted-foreground hover:text-primary"
                    onClick={() => setShowForgotPassword(true)}
                  >
                    Forgot password?
                  </Button>
                </div>
                <PasswordInput
                  id="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
              </div>
              
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="remember-me"
                  checked={rememberMe}
                  onCheckedChange={(checked) => setRememberMe(checked === true)}
                />
                <label
                  htmlFor="remember-me"
                  className="text-sm text-muted-foreground cursor-pointer select-none"
                >
                  Remember me
                </label>
              </div>
              
              <Button type="submit" className="w-full" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Sign In
              </Button>
            </form>

            <div className="text-center text-sm text-muted-foreground">
              Don't have an account?{" "}
              <Button
                type="button"
                variant="link"
                className="p-0 h-auto font-normal text-primary hover:underline"
                onClick={() => switchMode(true)}
              >
                Create one
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
    </>
  );
};

export default Auth;
