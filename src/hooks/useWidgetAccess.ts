import { useState, useEffect, useCallback, createElement } from "react";
import { isNonEmptyString } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { ToastAction, type ToastActionElement } from "@/components/ui/toast";
import { useAuthSession } from "@/hooks/useAuthSession";

// Session expiration toast - only used for actual auth failures, not timeouts
const showSessionExpiredToast = () => {
  toast({
    title: "Session Expired",
    description: "Your session has ended. Please log in again.",
    variant: "destructive",
    duration: 15000,
    action: createElement(
      ToastAction,
      {
        altText: "Log in again",
        onClick: () => {
          window.location.href = "/auth";
        },
      },
      "Log in again"
    ) as unknown as ToastActionElement,
  });
};

export interface AccessibleWidget {
  id: string;
  domain: string;
  primary_color?: string;
  position?: string;
  enabled?: boolean;
  widget_title: string | null;
  accessType: "owner" | "agent" | "assigned";
  created_at?: string;
  owner_user_id?: string | null;
  owner_email?: string;
  owner_plan?: string;
}

export interface WidgetAccessState {
  widgets: AccessibleWidget[];
  isLoading: boolean;
  isAdmin: boolean;
  hasAnyAccess: boolean;
  ownedWidgetIds: Set<string>;
  agentWidgetIds: Set<string>;
  assignedWidgetIds: Set<string>;
  userId: string | null;
  userEmail: string | null;
  needsPasswordChange: boolean;
  refetch: () => Promise<void>;
}

// Maximum time to wait for widget access data before timing out
const WIDGET_ACCESS_TIMEOUT_MS = 10000;

export const useWidgetAccess = (): WidgetAccessState => {
  const { user, isLoading: authLoading, isInitialized, error: authError } = useAuthSession();
  const [widgets, setWidgets] = useState<AccessibleWidget[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [needsPasswordChange, setNeedsPasswordChange] = useState(false);
  const [ownedWidgetIds, setOwnedWidgetIds] = useState<Set<string>>(new Set());
  const [agentWidgetIds, setAgentWidgetIds] = useState<Set<string>>(new Set());
  const [assignedWidgetIds, setAssignedWidgetIds] = useState<Set<string>>(new Set());

  const fetchAccess = useCallback(async () => {
    // Wait for auth to initialize
    if (!isInitialized) {
      return;
    }
    
    setIsLoading(true);
    
    try {
      // Timeout errors should NOT force sign out - could be network issue
      // Only log and continue with empty state
      if (authError) {
        console.log('[useWidgetAccess] Auth had an issue (possibly timeout):', authError.message);
        // Don't show toast or sign out on timeout - user can still try to use the app
        setWidgets([]);
        setIsAdmin(false);
        setUserId(null);
        setUserEmail(null);
        setOwnedWidgetIds(new Set());
        setAgentWidgetIds(new Set());
        setAssignedWidgetIds(new Set());
        setIsLoading(false);
        return;
      }
      
      if (!user) {
        console.log('[useWidgetAccess] No session found');
        setWidgets([]);
        setIsAdmin(false);
        setUserId(null);
        setUserEmail(null);
        setOwnedWidgetIds(new Set());
        setAgentWidgetIds(new Set());
        setAssignedWidgetIds(new Set());
        setIsLoading(false);
        return;
      }

      // Small delay to ensure session tokens are fully propagated after sign-in
      // This helps prevent race conditions with new Google sign-ins
      await new Promise(resolve => setTimeout(resolve, 50));

      setUserId(user.id);
      setUserEmail(user.email || null);

      // First check if user is admin (use RPC for reliability; falls back to direct select)
      const [{ data: rolesData, error: rolesError }, { data: adminRpc, error: adminRpcError }] = await Promise.all([
        supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', user.id),
        supabase.rpc('has_role', { _user_id: user.id, _role: 'admin' })
      ]);

      if (rolesError) {
        console.error('[useWidgetAccess] Error fetching roles:', rolesError);
      }
      if (adminRpcError) {
        console.warn('[useWidgetAccess] Admin RPC check failed, falling back to roles select:', adminRpcError);
      }

      const roles = (rolesData || []).map(r => r.role);
      const userIsAdmin = adminRpcError ? roles.includes('admin') : Boolean(adminRpc);
      setIsAdmin(userIsAdmin);

      // If admin, fetch ALL widgets with owner info and plan data
      if (userIsAdmin) {
        const { data: allWidgets, error: allWidgetsError } = await supabase
          .from('widget_configurations')
          .select('id, domain, primary_color, position, enabled, widget_title, created_at, owner_user_id')
          .order('created_at', { ascending: false });

        if (allWidgetsError) {
          console.error('[useWidgetAccess] Error fetching all widgets:', allWidgetsError);
        }

        // Fetch owner emails and plans for admin view
        const ownerIds = [...new Set((allWidgets || []).map(w => w.owner_user_id).filter(isNonEmptyString))];
        
        // Fetch subscriptions for all owners
        const { data: subscriptions } = await supabase
          .from('subscriptions')
          .select('user_id, plan_type')
          .in('user_id', ownerIds);

        // Fetch user emails via edge function
        let ownerEmails: Record<string, string> = {};
        if (ownerIds.length > 0) {
          try {
            const { data: emailData } = await supabase.functions.invoke('get-user-emails-batch', {
              body: { userIds: ownerIds }
            });
            if (emailData?.emails) {
              ownerEmails = emailData.emails;
            }
          } catch (e) {
            console.warn('[useWidgetAccess] Could not fetch owner emails:', e);
          }
        }

        const subscriptionMap = new Map((subscriptions || []).map(s => [s.user_id, s.plan_type]));

        const adminWidgets: AccessibleWidget[] = (allWidgets || []).map(widget => ({
          ...widget,
          accessType: "owner" as const, // Admins have full access
          owner_email: widget.owner_user_id ? ownerEmails[widget.owner_user_id] : undefined,
          owner_plan: widget.owner_user_id ? subscriptionMap.get(widget.owner_user_id) : undefined
        }));

        setWidgets(adminWidgets);
        setOwnedWidgetIds(new Set(adminWidgets.map(w => w.id)));
        setAgentWidgetIds(new Set());
        setAssignedWidgetIds(new Set());
        setIsLoading(false);
        return;
      }

      // For non-admin users, fetch based on access type
      // First, get agent and assignment widget IDs, then fetch widgets directly
      const [ownedResult, agentResult, assignedResult] = await Promise.all([
        // Fetch owned widgets
        supabase
          .from('widget_configurations')
          .select('id, domain, primary_color, position, enabled, widget_title')
          .eq('owner_user_id', user.id)
          .order('created_at', { ascending: false }),
        
        // Fetch support agent records (widget_id only)
        supabase
          .from('support_agents')
          .select('widget_id, password_change_required')
          .eq('user_id', user.id),
        
        // Fetch widget assignments (widget_id only)
        supabase
          .from('user_widget_assignments')
          .select('widget_id')
          .eq('user_id', user.id)
      ]);

      // Collect widget IDs from agent and assignment records
      const agentWidgetIdList = (agentResult.data || []).map((a) => a.widget_id).filter(isNonEmptyString);
      const assignedWidgetIdList = (assignedResult.data || []).map((a) => a.widget_id).filter(isNonEmptyString);
      const allAccessWidgetIds = [...new Set([...agentWidgetIdList, ...assignedWidgetIdList])];
      
      // Fetch widget details for agent/assigned widgets directly
      let agentAssignedWidgets: Array<Omit<AccessibleWidget, 'accessType'>> = [];
      if (allAccessWidgetIds.length > 0) {
        const { data: widgetDetails, error: widgetError } = await supabase
          .from('widget_configurations')
          .select('id, domain, primary_color, position, enabled, widget_title')
          .in('id', allAccessWidgetIds);
        
        if (widgetError) {
          console.error('[useWidgetAccess] Error fetching agent/assigned widgets:', widgetError);
        } else {
          agentAssignedWidgets = widgetDetails || [];
        }
      }
      
      // Check for password change requirement
      const requiresChange = (agentResult.data || []).some((agent) => agent.password_change_required === true);
      setNeedsPasswordChange(requiresChange);

      // Track widget IDs by access type
      const ownedIds = new Set<string>();
      const agentIds = new Set<string>(agentWidgetIdList);
      const assignIds = new Set<string>();

      // Process owned widgets
      const allWidgets: AccessibleWidget[] = [];
      
      if (ownedResult.data) {
        ownedResult.data.forEach(widget => {
          ownedIds.add(widget.id);
          allWidgets.push({
            ...widget,
            accessType: "owner"
          });
        });
      }

      // Process agent/assigned widgets from the directly-fetched widget details
      agentAssignedWidgets.forEach((widget) => {
        // Skip if already owned
        if (ownedIds.has(widget.id)) {
          // Remove from agentIds if it was owned
          agentIds.delete(widget.id);
          return;
        }
        
        // Determine if it's an agent widget or assigned widget
        const isAgentWidget = agentWidgetIdList.includes(widget.id);
        const isAssignedWidget = assignedWidgetIdList.includes(widget.id);
        
        if (isAgentWidget) {
          // Only add if not already in the list
          if (!allWidgets.some(w => w.id === widget.id)) {
            allWidgets.push({
              ...widget,
              accessType: "agent"
            });
          }
        } else if (isAssignedWidget) {
          assignIds.add(widget.id);
          if (!allWidgets.some(w => w.id === widget.id)) {
            allWidgets.push({
              ...widget,
              accessType: "assigned"
            });
          }
        }
      });

      setOwnedWidgetIds(ownedIds);
      setAgentWidgetIds(agentIds);
      setAssignedWidgetIds(assignIds);
      setWidgets(allWidgets);
    } catch (error) {
      console.error('[useWidgetAccess] Error fetching widget access:', error);
      setWidgets([]);
    } finally {
      setIsLoading(false);
    }
  }, [user, isInitialized, authError]);

  // Failsafe timeout to prevent infinite loading
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (isLoading) {
        console.warn('[useWidgetAccess] Timeout reached, forcing loading complete');
        setIsLoading(false);
      }
    }, WIDGET_ACCESS_TIMEOUT_MS);

    return () => clearTimeout(timeout);
  }, [isLoading]);

  useEffect(() => {
    fetchAccess();
  }, [fetchAccess]);

  const hasAnyAccess = widgets.length > 0 || isAdmin;

  return {
    widgets,
    isLoading,
    isAdmin,
    hasAnyAccess,
    ownedWidgetIds,
    agentWidgetIds,
    assignedWidgetIds,
    userId,
    userEmail,
    needsPasswordChange,
    refetch: fetchAccess
  };
};

// Helper function to get access type badge color
export const getAccessTypeBadgeColor = (accessType: "owner" | "agent" | "assigned"): string => {
  switch (accessType) {
    case "owner":
      return "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
    case "agent":
      return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200";
    case "assigned":
      return "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200";
    default:
      return "bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200";
  }
};

// Helper function to get access type label
export const getAccessTypeLabel = (accessType: "owner" | "agent" | "assigned"): string => {
  switch (accessType) {
    case "owner":
      return "Owner";
    case "agent":
      return "Agent";
    case "assigned":
      return "Assigned";
    default:
      return "Unknown";
  }
};
