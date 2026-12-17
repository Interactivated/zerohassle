/**
 * Shared auth recovery utilities to clear cache, service workers, and session data
 */

import { clearAllAuthData, attemptAutoRecovery, isAuthError, canAttemptRecovery } from "@/hooks/useAuthSession";

/**
 * Clears all browser caches, unregisters service workers, removes Supabase session data,
 * and reloads the page. Use this to recover from stuck auth states.
 */
export async function clearAuthCacheAndReload(): Promise<void> {
  console.log("[AuthRecovery] Starting cache and session cleanup...");

  try {
    // Clear all Supabase auth data first
    await clearAllAuthData();
    
    // Clear all browser caches
    if ("caches" in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
      console.log("[AuthRecovery] Cleared browser caches:", cacheNames.length);
    }

    // Unregister all service workers
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
      console.log("[AuthRecovery] Unregistered service workers:", registrations.length);
    }

  } catch (error) {
    console.error("[AuthRecovery] Error during cleanup:", error);
  }

  // Always reload regardless of errors
  window.location.reload();
}

/**
 * Simple page reload
 */
export function reloadPage(): void {
  window.location.reload();
}

/**
 * Clear only auth data without full cache clear or reload
 * Useful for recovering from bad token states without losing other cached data
 */
export async function clearAuthDataOnly(): Promise<void> {
  console.log("[AuthRecovery] Clearing auth data only...");
  await clearAllAuthData();
}

/**
 * Attempts automatic recovery from an auth error.
 * Returns true if recovery was attempted, false if max retries exceeded.
 * This is a non-reloading recovery that clears tokens and lets the user log in again.
 */
export async function tryAutoRecovery(error?: Error): Promise<boolean> {
  if (error && !isAuthError(error)) {
    console.log("[AuthRecovery] Not an auth error, skipping auto-recovery");
    return false;
  }
  
  if (!canAttemptRecovery()) {
    console.warn("[AuthRecovery] Max auto-recovery attempts exceeded");
    return false;
  }
  
  console.log("[AuthRecovery] Attempting automatic recovery...");
  await attemptAutoRecovery();
  return true;
}

/**
 * Wraps a Supabase operation with automatic error recovery.
 * If the operation fails with an auth error, it attempts recovery and retries once.
 */
export async function withAutoRecovery<T>(
  operation: () => Promise<T>,
  onRecovery?: () => void
): Promise<T> {
  try {
    return await operation();
  } catch (error: any) {
    if (isAuthError(error) && canAttemptRecovery()) {
      console.log("[AuthRecovery] Operation failed with auth error, attempting recovery...");
      await attemptAutoRecovery();
      onRecovery?.();
      // Retry the operation once after recovery
      return await operation();
    }
    throw error;
  }
}
