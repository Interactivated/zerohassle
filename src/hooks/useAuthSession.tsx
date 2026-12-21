import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";

// Refresh token 5 minutes before expiry
const REFRESH_THRESHOLD_MS = 5 * 60 * 1000;
const REFRESH_CHECK_INTERVAL_MS = 60 * 1000; // Check every minute
const MAX_AUTH_RETRIES = 2; // Maximum auto-recovery attempts before giving up
const AUTH_ERROR_PATTERNS = [
  'jwt', 'token', 'claim', 'invalid', 'expired', 'unauthorized', 
  'bad_jwt', 'missing sub', 'malformed', 'signature'
];

interface AuthSessionContextType {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isInitialized: boolean;
  error: Error | null;
  refreshSession: () => Promise<Session | null>;
}

const AuthSessionContext = createContext<AuthSessionContextType | null>(null);

// Session cache to prevent multiple simultaneous getSession calls
let sessionCache: { session: Session | null; timestamp: number } | null = null;
const CACHE_TTL_MS = 5000; // 5 second cache for PWA resilience

// Track auto-recovery attempts to prevent infinite loops
let authRecoveryAttempts = 0;
let lastRecoveryTime = 0;
const RECOVERY_COOLDOWN_MS = 30000; // 30 second cooldown between recovery attempts

function isAuthError(error: unknown): boolean {
  if (!error) return false;
  const message = getErrorMessage(error, String(error)).toLowerCase();
  return AUTH_ERROR_PATTERNS.some(pattern => message.includes(pattern));
}

function canAttemptRecovery(): boolean {
  const now = Date.now();
  // Reset counter if cooldown has passed
  if (now - lastRecoveryTime > RECOVERY_COOLDOWN_MS) {
    authRecoveryAttempts = 0;
  }
  return authRecoveryAttempts < MAX_AUTH_RETRIES;
}

function recordRecoveryAttempt() {
  authRecoveryAttempts++;
  lastRecoveryTime = Date.now();
  console.log(`[AuthSession] Recovery attempt ${authRecoveryAttempts}/${MAX_AUTH_RETRIES}`);
}

async function getCachedSession(): Promise<{ session: Session | null; timedOut: boolean; error?: Error }> {
  // Return cached session if still valid
  if (sessionCache && Date.now() - sessionCache.timestamp < CACHE_TTL_MS) {
    return { session: sessionCache.session, timedOut: false };
  }

  // Race between getSession and timeout (5s - faster feedback for users)
  const sessionPromise = supabase.auth.getSession();
  const timeoutPromise = new Promise<{ data: { session: null }; timedOut: true; error?: undefined }>((resolve) =>
    setTimeout(() => resolve({ data: { session: null }, timedOut: true }), 5000)
  );

  try {
    const result = await Promise.race([
      sessionPromise.then((r) => ({ ...r, timedOut: false })),
      timeoutPromise,
    ]);

    if ('error' in result && result.error) {
      return { session: null, timedOut: false, error: result.error };
    }

    const session = result.data?.session ?? null;

    // Cache the result
    if (!result.timedOut) {
      sessionCache = { session, timestamp: Date.now() };
    }

    return { session, timedOut: result.timedOut };
  } catch (err) {
    return { session: null, timedOut: false, error: err instanceof Error ? err : new Error(String(err)) };
  }
}

// Clear cache when auth state changes
function clearSessionCache() {
  sessionCache = null;
}

// Fully clear all auth data including localStorage (for logout/corruption recovery)
async function clearAllAuthData(): Promise<void> {
  sessionCache = null;
  
  // Clear Supabase-related localStorage items
  if (typeof window !== 'undefined') {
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
    
    console.log('[AuthSession] Cleared all auth data from storage');
  }
}

// Auto-recovery: attempt to clear tokens and retry session
async function attemptAutoRecovery(): Promise<Session | null> {
  if (!canAttemptRecovery()) {
    console.warn('[AuthSession] Max recovery attempts reached, giving up');
    return null;
  }
  
  recordRecoveryAttempt();
  console.log('[AuthSession] Attempting auto-recovery...');
  
  // Clear all auth data
  await clearAllAuthData();
  
  // Wait a moment for cleanup to settle
  await new Promise(resolve => setTimeout(resolve, 100));
  
  // Try to get session again (should return null after cleanup)
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session ?? null;
  } catch {
    return null;
  }
}

interface AuthSessionProviderProps {
  children: ReactNode;
}

export function AuthSessionProvider({ children }: AuthSessionProviderProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isInitialized, setIsInitialized] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const refreshIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshSession = useCallback(async (): Promise<Session | null> => {
    clearSessionCache();
    try {
      const { data, error: refreshError } = await supabase.auth.refreshSession();
      
      if (refreshError) {
        console.warn("[AuthSession] Silent refresh failed:", refreshError.message);
        
        // Auto-recover from auth errors
        if (isAuthError(refreshError) && canAttemptRecovery()) {
          console.log("[AuthSession] Auth error detected during refresh, attempting auto-recovery...");
          const recoveredSession = await attemptAutoRecovery();
          if (recoveredSession) {
            setSession(recoveredSession);
            return recoveredSession;
          }
          // Recovery cleared tokens, user needs to log in again
          setSession(null);
          return null;
        }
        
        return session;
      }
      
      if (data.session) {
        // Reset recovery attempts on successful refresh
        authRecoveryAttempts = 0;
        setSession(data.session);
        sessionCache = { session: data.session, timestamp: Date.now() };
        return data.session;
      }
    } catch (err) {
      console.warn("[AuthSession] Silent refresh error:", err);
      
      // Auto-recover from unexpected errors
      if (isAuthError(err) && canAttemptRecovery()) {
        console.log("[AuthSession] Unexpected auth error, attempting auto-recovery...");
        await attemptAutoRecovery();
        setSession(null);
        return null;
      }
    }
    return session;
  }, [session]);

  // Silent background refresh - checks if token is expiring soon
  useEffect(() => {
    const checkAndRefresh = async () => {
      if (!session?.expires_at) return;
      
      const expiresAt = session.expires_at * 1000;
      const now = Date.now();
      const timeUntilExpiry = expiresAt - now;
      
      if (timeUntilExpiry > 0 && timeUntilExpiry <= REFRESH_THRESHOLD_MS) {
        console.log("[AuthSession] Token expiring soon, refreshing silently...");
        await refreshSession();
      }
    };

    // Start interval when we have a session
    if (session) {
      refreshIntervalRef.current = setInterval(checkAndRefresh, REFRESH_CHECK_INTERVAL_MS);
      // Also check immediately
      checkAndRefresh();
    }

    return () => {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
        refreshIntervalRef.current = null;
      }
    };
  }, [session?.expires_at, refreshSession]);

  // Handle "Remember me" - clear session on browser close if not remembered
  useEffect(() => {
    const handleBeforeUnload = () => {
      // Only clear if this is a browser close (not a navigation)
      // Check if user explicitly chose not to remember
      const sessionOnly = sessionStorage.getItem('zh-session-only') === 'true';
      
      if (sessionOnly && session) {
        // Mark session for cleanup - actual cleanup happens on next page load
        // if session was created without "remember me"
        localStorage.setItem('zh-clear-on-load', 'true');
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [session]);

  // On mount, check if we need to clear session from previous "no remember" login
  useEffect(() => {
    const shouldClear = localStorage.getItem('zh-clear-on-load') === 'true';
    if (shouldClear) {
      localStorage.removeItem('zh-clear-on-load');
      // Only clear if this is a fresh browser session (sessionStorage is empty)
      const wasNavigating = sessionStorage.getItem('zh-navigating');
      if (!wasNavigating) {
        console.log('[AuthSession] Clearing session due to "Remember me" not being checked');
        clearAllAuthData().then(() => {
          supabase.auth.signOut();
        });
      }
    }
    
    // Set navigation flag for SPA navigation detection
    sessionStorage.setItem('zh-navigating', 'true');
  }, []);

  // Network reconnection and visibility change detection
  useEffect(() => {
    if (!session) return;

    const handleOnline = () => {
      console.log("[AuthSession] Network reconnected, refreshing session...");
      refreshSession();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && session?.expires_at) {
        const expiresAt = session.expires_at * 1000;
        const now = Date.now();
        // Refresh if token expired or expiring soon while tab was hidden
        if (now >= expiresAt || expiresAt - now <= REFRESH_THRESHOLD_MS) {
          console.log("[AuthSession] Tab visible with stale token, refreshing...");
          refreshSession();
        }
      }
    };

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [session, refreshSession]);

  useEffect(() => {
    let isMounted = true;

    // FAILSAFE: Force initialization after 3 seconds no matter what
    // This prevents infinite loading states from PWA/session mismatches
    const failsafeTimer = setTimeout(() => {
      if (isMounted && !isInitialized) {
        console.warn("[AuthSession] Failsafe triggered - forcing initialization after 3s");
        setIsInitialized(true);
        setIsLoading(false);
        // Don't set error - just proceed with null session (user can log in)
      }
    }, 3000);

    // Set up auth state listener FIRST (recommended by Supabase)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      console.log("[AuthSession] Auth state changed:", event);
      
      // Clear cache on auth changes
      clearSessionCache();
      
      // On sign out, ensure all storage is cleared
      if (event === 'SIGNED_OUT') {
        clearAllAuthData();
      }
      
      if (isMounted) {
        setSession(newSession);
        setIsInitialized(true);
        setIsLoading(false);
      }
    });

    // THEN check for existing session (with timeout protection and auto-recovery)
    const initSession = async () => {
      try {
        const { session: existingSession, timedOut, error: sessionError } = await getCachedSession();
        
        if (timedOut) {
          console.warn("[AuthSession] Initial session check timed out");
          if (isMounted) {
            setError(new Error("Session check timed out"));
            setSession(null);
            setIsInitialized(true);
            setIsLoading(false);
          }
          return;
        }
        
        // Handle auth errors with auto-recovery
        if (sessionError && isAuthError(sessionError)) {
          console.warn("[AuthSession] Auth error during session init:", sessionError.message);
          
          if (canAttemptRecovery()) {
            console.log("[AuthSession] Attempting auto-recovery during init...");
            const recoveredSession = await attemptAutoRecovery();
            
            if (isMounted) {
              setSession(recoveredSession);
              setIsInitialized(true);
              setIsLoading(false);
              if (!recoveredSession) {
                // Clear error state since we recovered (even if to null session)
                setError(null);
              }
            }
            return;
          }
        }
        
        if (isMounted) {
          // Reset recovery attempts on successful session load
          if (existingSession) {
            authRecoveryAttempts = 0;
          }
          setSession(existingSession);
          setIsInitialized(true);
          setIsLoading(false);
        }
      } catch (err) {
        console.error("[AuthSession] Error getting session:", err);
        
        // Auto-recover from auth errors
        if (isAuthError(err) && canAttemptRecovery()) {
          console.log("[AuthSession] Auto-recovering from init error...");
          await attemptAutoRecovery();
          
          if (isMounted) {
            setSession(null);
            setError(null); // Clear error since we recovered
            setIsInitialized(true);
            setIsLoading(false);
          }
          return;
        }
        
        if (isMounted) {
          setError(err instanceof Error ? err : new Error("Failed to get session"));
          setSession(null);
          setIsInitialized(true);
          setIsLoading(false);
          clearSessionCache();
        }
      }
    };

    initSession();

    return () => {
      isMounted = false;
      clearTimeout(failsafeTimer);
      subscription.unsubscribe();
    };
  }, [isInitialized]);

  const value: AuthSessionContextType = {
    session,
    user: session?.user ?? null,
    isLoading,
    isInitialized,
    error,
    refreshSession,
  };

  return (
    <AuthSessionContext.Provider value={value}>
      {children}
    </AuthSessionContext.Provider>
  );
}

export function useAuthSession(): AuthSessionContextType {
  const context = useContext(AuthSessionContext);
  
  if (!context) {
    throw new Error("useAuthSession must be used within an AuthSessionProvider");
  }
  
  return context;
}

// Standalone functions for places that can't use the hook (edge cases)
export { getCachedSession, clearAllAuthData, attemptAutoRecovery, isAuthError, canAttemptRecovery };
