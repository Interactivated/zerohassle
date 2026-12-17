import { ReactNode, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuthSession } from "@/hooks/useAuthSession";
import { AppShellLoader } from "@/components/AppShellLoader";
import { supabase } from "@/integrations/supabase/client";

interface ProtectedRouteProps {
  children: ReactNode;
}

/**
 * ProtectedRoute - Single source of truth for auth protection
 * 
 * Uses the global AuthSessionProvider state to:
 * 1. Show loading while auth is initializing
 * 2. Redirect to /auth if no session
 * 3. Render children if authenticated
 * 
 * This eliminates per-page getSession() calls and prevents redirect loops.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { session, isInitialized, isLoading } = useAuthSession();

  // Still initializing - show loader
  if (!isInitialized || isLoading) {
    return <AppShellLoader routePath={window.location.pathname} />;
  }

  // Not authenticated - redirect to login
  if (!session) {
    return <Navigate to="/auth" replace />;
  }

  // Authenticated - render children
  return <>{children}</>;
}

/**
 * AdminRoute - Extends ProtectedRoute with admin role check
 * 
 * Uses has_role database function to verify admin status server-side.
 * Redirects to home if user is not an admin.
 */
export function AdminRoute({ children }: ProtectedRouteProps) {
  const { session, isInitialized, isLoading } = useAuthSession();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [checkingRole, setCheckingRole] = useState(true);

  useEffect(() => {
    const checkAdminRole = async () => {
      if (!session?.user?.id) {
        setIsAdmin(false);
        setCheckingRole(false);
        return;
      }

      try {
        const { data: roles } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', session.user.id)
          .eq('role', 'admin');

        setIsAdmin(roles && roles.length > 0);
      } catch (error) {
        console.error('Error checking admin role:', error);
        setIsAdmin(false);
      } finally {
        setCheckingRole(false);
      }
    };

    if (isInitialized && !isLoading && session) {
      checkAdminRole();
    } else if (isInitialized && !isLoading && !session) {
      setCheckingRole(false);
    }
  }, [session, isInitialized, isLoading]);

  // Still initializing auth or checking role - show loader
  if (!isInitialized || isLoading || checkingRole) {
    return <AppShellLoader routePath={window.location.pathname} />;
  }

  // Not authenticated - redirect to login
  if (!session) {
    return <Navigate to="/auth" replace />;
  }

  // Not an admin - redirect to home
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  // Admin authenticated - render children
  return <>{children}</>;
}
