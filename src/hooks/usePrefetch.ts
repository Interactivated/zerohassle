import { useCallback } from "react";

// Route to lazy component mapping for prefetching
const routeComponentMap: Record<string, () => Promise<unknown>> = {
  "/widget": () => import("@/pages/Widget"),
  "/widget-config": () => import("@/pages/WidgetConfig"),
  "/auth": () => import("@/pages/Auth"),
  "/support-tickets": () => import("@/pages/SupportTickets"),
  "/change-password": () => import("@/pages/ChangePassword"),
  "/admin/users": () => import("@/pages/AdminUsers"),
  "/admin/chat-logs": () => import("@/pages/AdminChatLogs"),
  "/admin/audit-log": () => import("@/pages/AdminAuditLog"),
  "/chat-logs": () => import("@/pages/StoreAdminChatLogs"),
  "/support-dashboard": () => import("@/components/SupportDashboard").then(m => ({ default: m.SupportDashboard })),
  "/agent-settings": () => import("@/pages/AgentSettings"),
};

// Dynamic route patterns
const dynamicRoutePatterns: Array<{ pattern: RegExp; loader: () => Promise<unknown> }> = [
  { pattern: /^\/widget-config\/[\w-]+$/, loader: () => import("@/pages/WidgetEdit") },
  { pattern: /^\/analytics\/[\w-]+$/, loader: () => import("@/pages/WidgetAnalytics") },
  { pattern: /^\/open\/session\/[\w-]+$/, loader: () => import("@/pages/OpenSession") },
];

// Cache to prevent duplicate prefetch attempts
const prefetchedRoutes = new Set<string>();

/**
 * Prefetch a route's lazy component
 */
export const prefetchRoute = (path: string): void => {
  // Skip if already prefetched
  if (prefetchedRoutes.has(path)) return;

  // Check static routes first
  const staticLoader = routeComponentMap[path];
  if (staticLoader) {
    prefetchedRoutes.add(path);
    staticLoader().catch(() => {
      // Remove from cache if prefetch fails so it can be retried
      prefetchedRoutes.delete(path);
    });
    return;
  }

  // Check dynamic route patterns
  for (const { pattern, loader } of dynamicRoutePatterns) {
    if (pattern.test(path)) {
      prefetchedRoutes.add(path);
      loader().catch(() => {
        prefetchedRoutes.delete(path);
      });
      return;
    }
  }
};

/**
 * Hook that returns prefetch handlers for navigation links
 */
export const usePrefetch = () => {
  const handlePrefetch = useCallback((path: string) => {
    prefetchRoute(path);
  }, []);

  const createPrefetchHandlers = useCallback((path: string) => ({
    onMouseEnter: () => handlePrefetch(path),
    onFocus: () => handlePrefetch(path),
    onTouchStart: () => handlePrefetch(path),
  }), [handlePrefetch]);

  return { prefetchRoute: handlePrefetch, createPrefetchHandlers };
};
