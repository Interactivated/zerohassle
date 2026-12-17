import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation, Navigate } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { lazy, Suspense } from "react";
import { AppShellLoader } from "@/components/AppShellLoader";
import { CookieConsent } from "@/components/CookieConsent";
import { LazyLoadErrorBoundary } from "@/components/LazyLoadErrorBoundary";
import { AuthSessionProvider, useAuthSession } from "@/hooks/useAuthSession";
import { ProtectedRoute, AdminRoute } from "@/components/ProtectedRoute";
import { WidgetOwnerRoute } from "@/components/WidgetOwnerRoute";

// Lazy load routes to reduce initial bundle size
const Widget = lazy(() => import("./pages/Widget"));
const WidgetConfig = lazy(() => import("./pages/WidgetConfig"));
const OpenSession = lazy(() => import("./pages/OpenSession"));
const WidgetEdit = lazy(() => import("./pages/WidgetEdit"));
const WidgetAnalytics = lazy(() => import("./pages/WidgetAnalytics"));
const Auth = lazy(() => import("./pages/Auth"));
const SupportTickets = lazy(() => import("./pages/SupportTickets"));
const ChangePassword = lazy(() => import("./pages/ChangePassword"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminChatLogs = lazy(() => import("./pages/AdminChatLogs"));
const StoreAdminChatLogs = lazy(() => import("./pages/StoreAdminChatLogs"));
const AdminAuditLog = lazy(() => import("./pages/AdminAuditLog"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const AdminHealthCheck = lazy(() => import("./pages/AdminHealthCheck"));
const SupportDashboard = lazy(() => import("./components/SupportDashboard").then(m => ({ default: m.SupportDashboard })));
const AgentSettings = lazy(() => import("./pages/AgentSettings"));
const Settings = lazy(() => import("./pages/Settings"));
const AccountSettings = lazy(() => import("./pages/AccountSettings"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const HomeGate = () => {
  const { session, isInitialized, isLoading } = useAuthSession();

  if (!isInitialized || isLoading) {
    return <AppShellLoader routePath="/" />;
  }

  if (session) {
    return <Navigate to="/widget" replace />;
  }

  return <Auth />;
};

// Inner component that has access to router context
const AppRoutes = () => {
  const location = useLocation();
  
  return (
    <LazyLoadErrorBoundary>
      <Suspense fallback={<AppShellLoader routePath={location.pathname} />}>
        <Routes>
          <Route path="/" element={<HomeGate />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/open/session/:id" element={<OpenSession />} />
          
          {/* Protected routes - require authentication */}
          <Route path="/widget" element={<WidgetOwnerRoute><Widget /></WidgetOwnerRoute>} />
          <Route path="/widget-config" element={<WidgetOwnerRoute><WidgetConfig /></WidgetOwnerRoute>} />
          <Route path="/widget-config/:id" element={<WidgetOwnerRoute><WidgetEdit /></WidgetOwnerRoute>} />
          <Route path="/analytics/:widgetId" element={<WidgetOwnerRoute><WidgetAnalytics /></WidgetOwnerRoute>} />
          <Route path="/support-tickets" element={<ProtectedRoute><SupportTickets /></ProtectedRoute>} />
          <Route path="/change-password" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />
          <Route path="/admin/users" element={<AdminRoute><AdminUsers /></AdminRoute>} />
          <Route path="/admin/chat-logs" element={<AdminRoute><AdminChatLogs /></AdminRoute>} />
          <Route path="/admin/audit-log" element={<AdminRoute><AdminAuditLog /></AdminRoute>} />
          <Route path="/admin/settings" element={<AdminRoute><AdminSettings /></AdminRoute>} />
          <Route path="/admin/health" element={<AdminRoute><AdminHealthCheck /></AdminRoute>} />
          <Route path="/chat-logs" element={<ProtectedRoute><StoreAdminChatLogs /></ProtectedRoute>} />
          <Route path="/support-dashboard" element={<ProtectedRoute><SupportDashboard /></ProtectedRoute>} />
          <Route path="/agent-settings" element={<ProtectedRoute><AgentSettings /></ProtectedRoute>} />
          <Route path="/account-settings" element={<ProtectedRoute><AccountSettings /></ProtectedRoute>} />
          <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
          
          {/* Catch-all */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </LazyLoadErrorBoundary>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <TooltipProvider>
        <AuthSessionProvider>
          <Toaster />
          <Sonner />
          <CookieConsent />
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthSessionProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
