import { ReactNode, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuthSession } from "@/hooks/useAuthSession";
import { AppShellLoader } from "@/components/AppShellLoader";
import { supabase } from "@/integrations/supabase/client";

interface WidgetOwnerRouteProps {
  children: ReactNode;
}

/**
 * WidgetOwnerRoute - Restricts access to widget management pages
 * 
 * This route guard ensures that:
 * 1. User is authenticated
 * 2. User is NOT a support-agent-only user (they get redirected to support desk)
 * 3. User is either an admin, widget owner, or assigned user (not just agent)
 * 
 * Support agents invited via the SupportAgentManager should only have access
 * to the support desk, not widget configuration pages.
 */
export function WidgetOwnerRoute({ children }: WidgetOwnerRouteProps) {
  const { session, user, isInitialized, isLoading } = useAuthSession();
  const [accessState, setAccessState] = useState<{
    checking: boolean;
    hasWidgetAccess: boolean;
    isSupportAgentOnly: boolean;
  }>({
    checking: true,
    hasWidgetAccess: false,
    isSupportAgentOnly: false,
  });

  useEffect(() => {
    const checkAccess = async () => {
      if (!user?.id) {
        setAccessState({
          checking: false,
          hasWidgetAccess: false,
          isSupportAgentOnly: false,
        });
        return;
      }

      try {
        // Small delay to ensure session tokens are fully propagated after sign-in
        // This helps prevent race conditions with new Google sign-ins
        await new Promise(resolve => setTimeout(resolve, 100));

        // Run all checks in parallel
        const [
          { data: isAdmin, error: adminError },
          { data: ownedWidgets, error: ownedError },
          { data: assignedWidgets, error: assignedError },
          { data: agentWidgets, error: agentError }
        ] = await Promise.all([
          // Check if user is an admin
          supabase.rpc('has_role', { _user_id: user.id, _role: 'admin' as any }),
          
          // Check if user owns any widgets
          supabase
            .from('widget_configurations')
            .select('id')
            .eq('owner_user_id', user.id)
            .limit(1),
          
          // Check if user is assigned to any widgets
          supabase
            .from('user_widget_assignments')
            .select('widget_id')
            .eq('user_id', user.id)
            .limit(1),
          
          // Check if user is a support agent for any widgets
          supabase
            .from('support_agents')
            .select('widget_id')
            .eq('user_id', user.id)
            .limit(1)
        ]);

        // If any queries failed with auth errors, treat as new user (session might still be propagating)
        const hasAuthError = [adminError, ownedError, assignedError, agentError].some(
          err => err?.message?.toLowerCase().includes('jwt') || 
                 err?.message?.toLowerCase().includes('claim') ||
                 err?.code === 'PGRST301'
        );

        if (hasAuthError) {
          console.log('[WidgetOwnerRoute] Auth error during access check, treating as new user:', { adminError, ownedError, assignedError, agentError });
          setAccessState({
            checking: false,
            hasWidgetAccess: true, // Allow new user access
            isSupportAgentOnly: false,
          });
          return;
        }

        const hasOwnedWidgets = (ownedWidgets?.length ?? 0) > 0;
        const hasAssignedWidgets = (assignedWidgets?.length ?? 0) > 0;
        const hasAgentWidgets = (agentWidgets?.length ?? 0) > 0;

        // NEW USER DETECTION: User is a fresh signup if they have no widgets, no assignments, and no agent roles
        const isNewUser = !hasOwnedWidgets && !hasAssignedWidgets && !hasAgentWidgets;

        // User has widget access if they're admin, own widgets, are assigned, OR are a new user (can create first widget)
        const hasWidgetAccess = Boolean(isAdmin) || hasOwnedWidgets || hasAssignedWidgets || isNewUser;
        
        // User is support-agent-only if they ONLY have agent access (no ownership/assignment/admin)
        const isSupportAgentOnly = hasAgentWidgets && !Boolean(isAdmin) && !hasOwnedWidgets && !hasAssignedWidgets;

        console.log('[WidgetOwnerRoute] Access check:', {
          userId: user.id,
          isAdmin,
          hasOwnedWidgets,
          hasAssignedWidgets,
          hasAgentWidgets,
          isNewUser,
          hasWidgetAccess,
          isSupportAgentOnly
        });

        setAccessState({
          checking: false,
          hasWidgetAccess,
          isSupportAgentOnly,
        });
      } catch (error) {
        console.error('[WidgetOwnerRoute] Error checking access:', error);
        setAccessState({
          checking: false,
          hasWidgetAccess: false,
          isSupportAgentOnly: false,
        });
      }
    };

    if (isInitialized && !isLoading && user) {
      checkAccess();
    } else if (isInitialized && !isLoading && !user) {
      setAccessState({
        checking: false,
        hasWidgetAccess: false,
        isSupportAgentOnly: false,
      });
    }
  }, [user, isInitialized, isLoading]);

  // Still initializing auth or checking access - show loader
  if (!isInitialized || isLoading || accessState.checking) {
    return <AppShellLoader routePath={window.location.pathname} />;
  }

  // Not authenticated - redirect to login
  if (!session) {
    // Preserve the original deep-link (e.g. /widget?tab=subscription) so we can
    // restore it after the user logs in.
    try {
      const intended = `${window.location.pathname}${window.location.search}${window.location.hash || ""}`;
      if (intended.startsWith("/")) {
        sessionStorage.setItem("zh-post-login-redirect", intended);
      }
    } catch {
      // Ignore storage errors (private mode, disabled storage, etc.)
    }
    return <Navigate to="/auth" replace />;
  }

  // Support agent only - redirect to support desk
  if (accessState.isSupportAgentOnly) {
    console.log('[WidgetOwnerRoute] Support agent detected, redirecting to support desk');
    return <Navigate to="/support-dashboard" replace />;
  }

  // No widget access at all - redirect to support desk (they might have access there)
  if (!accessState.hasWidgetAccess) {
    return <Navigate to="/support-dashboard" replace />;
  }

  // Has widget access - render children
  return <>{children}</>;
}
