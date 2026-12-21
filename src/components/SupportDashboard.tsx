import { useEffect, useState, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { LiveChatInterface } from "./LiveChatInterface";
import { TicketManagement } from "./TicketManagement";
import { TicketDetailView } from "./TicketDetailView";
import { PushNotificationBanner } from "./PushNotificationBanner";
import { ThemeToggle } from "./ThemeToggle";
import { SupportDashboardInsights } from "./SupportDashboardInsights";

import { Clock, MessageSquare, Menu, Ticket, LogOut, Headphones, Settings, Home, RefreshCw } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { playNotificationSound } from "@/utils/notificationSound";
import { useIsMobile } from "@/hooks/use-mobile";
import { useWidgetAccess } from "@/hooks/useWidgetAccess";
import { SupportSearchBar } from "./SupportSearchBar";

interface SupportSession {
  id: string;
  conversation_id: string;
  status: string;
  created_at: string;
  joined_at: string | null;
  resolved_at: string | null;
  last_requested_at: string | null;
  unread_count: number | null;
  user_email: string | null;
  widget_configurations: {
    id: string;
    domain: string;
    widget_title: string | null;
  } | null;
  chat_conversations: {
    source_domain: string | null;
    created_at: string;
  } | null;
}

// Helper to detect if a session was re-opened (requested again after being created)
const isReopenedSession = (session: SupportSession): boolean => {
  if (!session.last_requested_at || !session.created_at) return false;
  const createdAt = new Date(session.created_at).getTime();
  const lastRequested = new Date(session.last_requested_at).getTime();
  // Consider re-opened if last_requested_at is more than 1 minute after created_at
  return lastRequested > createdAt + 60000;
};

export const SupportDashboard = () => {
  const [sessions, setSessions] = useState<SupportSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<SupportSession | null>(null);
  const [selectedTicket, setSelectedTicket] = useState<string | null>(null);
  const [selectedWidget, setSelectedWidget] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>("pending");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { planFeatures } = usePlanFeatures();
  const { toast } = useToast();
  const previousPendingCountRef = useRef<number>(0);
  const isMobile = useIsMobile();
  
  // Single-flight lock for deep-link auto-join to prevent duplicate join calls
  const deepLinkJoinLockRef = useRef<string | null>(null);
  const deepLinkLockTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup lock timeout on unmount
  useEffect(() => {
    return () => {
      if (deepLinkLockTimeoutRef.current) {
        clearTimeout(deepLinkLockTimeoutRef.current);
      }
      deepLinkJoinLockRef.current = null;
    };
  }, []);

  // Helper to acquire lock with auto-reset after timeout
  const acquireDeepLinkLock = (lockKey: string) => {
    deepLinkJoinLockRef.current = lockKey;
    // Clear any existing timeout
    if (deepLinkLockTimeoutRef.current) {
      clearTimeout(deepLinkLockTimeoutRef.current);
    }
    // Auto-reset lock after 10 seconds (in case join never completes)
    deepLinkLockTimeoutRef.current = setTimeout(() => {
      console.log("[SupportDashboard] Deep-link lock auto-reset after timeout");
      deepLinkJoinLockRef.current = null;
    }, 10000);
  };

  // Helper to release lock after successful join
  const releaseDeepLinkLock = () => {
    if (deepLinkLockTimeoutRef.current) {
      clearTimeout(deepLinkLockTimeoutRef.current);
      deepLinkLockTimeoutRef.current = null;
    }
    // Keep lock value to prevent re-join on re-render, but clear timeout
    // Lock will be cleared on next different session or unmount
  };

  // Use unified widget access hook
  const { 
    widgets: accessibleWidgets, 
    isLoading: accessLoading, 
    hasAnyAccess,
    needsPasswordChange,
    ownedWidgetIds,
    assignedWidgetIds,
    isAdmin,
  } = useWidgetAccess();

  // Check if user can access the main dashboard (owner or assigned, not just agent)
  const canAccessDashboard = ownedWidgetIds.size > 0 || assignedWidgetIds.size > 0;

  // Transform accessible widgets to the expected format
  const widgets = accessibleWidgets.map(w => ({
    id: w.id,
    domain: w.domain,
    widget_title: w.widget_title
  }));

  // Handle password change redirect
  useEffect(() => {
    if (!accessLoading && needsPasswordChange) {
      navigate("/change-password");
    }
  }, [accessLoading, needsPasswordChange, navigate]);

  // No redirect - we'll show an empty state instead to preserve browser history

  useEffect(() => {
    if (!accessLoading && widgets.length > 0) {
      fetchSessions();
    }

    // Subscribe to realtime updates
    const channel = supabase
      .channel("support-dashboard")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "support_sessions",
        },
        (payload) => {
          console.log("[SupportDashboard] Realtime update received:", payload);
          fetchSessions();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [accessLoading, widgets.length]);

  const fetchSessions = async () => {
    setIsLoading(true);
    
    // ProtectedRoute already ensures user is authenticated - just get user
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
      console.log('[SupportDashboard] No user found');
      setIsLoading(false);
      return;
    }

    // Use widget IDs from the hook
    const widgetIds = widgets.map(w => w.id);

    if (widgetIds.length === 0) {
      setIsLoading(false);
      return;
    }

    let query = supabase
      .from("support_sessions")
      .select(
        `
        id, conversation_id, status, created_at, joined_at, resolved_at, last_requested_at, unread_count, user_email,
        widget_configurations!inner(id, domain, widget_title),
        chat_conversations(source_domain, created_at)
      `,
      )
      .in("widget_id", widgetIds)
      .order("created_at", { ascending: false });

    if (selectedWidget !== "all") {
      query = query.eq("widget_id", selectedWidget);
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching support sessions:", error);
      toast({
        title: "Error Loading Sessions",
        description: error.message || "Failed to load support sessions",
        variant: "destructive",
      });
      setIsLoading(false);
      return;
    }

    if (data) {
      console.log("Fetched support sessions:", data.length, "total");
      const pendingCount = data.filter((s) => s.status === "pending").length;
      console.log("Session status counts:", {
        pending: pendingCount,
        active: data.filter((s) => s.status === "active").length,
        resolved: data.filter((s) => s.status === "resolved").length,
      });

      // Play notification sound if new pending session detected
      if (!isLoading && pendingCount > previousPendingCountRef.current && previousPendingCountRef.current > 0) {
        playNotificationSound();
        toast({
          title: "New Support Request",
          description: "A new customer needs assistance",
        });
      }

      previousPendingCountRef.current = pendingCount;
      setSessions(data);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    if (widgets.length > 0) {
      fetchSessions();
    }
  }, [selectedWidget, widgets.length]);

  // Auto-select session based on URL params (session or conversation)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const sessionParam = params.get("session") || params.get("sessionId");
    const conversationParam = params.get("conversation");

    // Skip if no params
    if (!sessionParam && !conversationParam) return;

    // Compute lock key for this deep-link request
    const lockKey = sessionParam || conversationParam || "";

    // Single-flight check: if we've already initiated a join for this session, skip
    if (deepLinkJoinLockRef.current === lockKey) {
      console.log("[SupportDashboard] Deep-link join already in progress for:", lockKey);
      return;
    }

    // Force "all" widgets filter when coming from email link
    if (selectedWidget !== "all") {
      console.log('[SupportDashboard] Forcing "all" widgets filter for deep link');
      setSelectedWidget("all");
      return; // Wait for next render with "all" filter
    }

    // If sessions aren't loaded yet or filter just changed, wait
    if (isLoading || sessions.length === 0) {
      console.log("[SupportDashboard] Waiting for sessions to load...");
      return;
    }

    // Try to find session in loaded sessions
    let matchedSession: SupportSession | undefined;

    if (sessionParam) {
      matchedSession = sessions.find((s) => s.id === sessionParam);
    } else if (conversationParam) {
      matchedSession = sessions.find((s) => s.conversation_id === conversationParam);
    }

    if (matchedSession) {
      // Acquire lock before joining
      acquireDeepLinkLock(lockKey);
      console.log("[SupportDashboard] Found session from URL:", matchedSession.id);
      setSelectedSession(matchedSession);
      handleJoinSession(matchedSession).then(() => {
        releaseDeepLinkLock();
      });

      // Show success toast
      toast({
        title: "Support Request Opened",
        description: `Viewing conversation from ${matchedSession.chat_conversations?.source_domain || "Unknown"}`,
      });

      // Clear URL params after successful selection
      window.history.replaceState({}, "", "/support-dashboard");
    } else {
      // Acquire lock before direct fetch
      acquireDeepLinkLock(lockKey);
      // If not in loaded sessions, try direct fetch
      console.log("[SupportDashboard] Session not in current list, attempting direct fetch...");
      fetchSessionDirectly(sessionParam, conversationParam).then(() => {
        releaseDeepLinkLock();
      });
    }
  }, [sessions, isLoading, location.search, selectedWidget]);

  const fetchSessionDirectly = async (sessionId?: string | null, conversationId?: string | null) => {
    try {
      const {
        data: { session: authSession },
      } = await supabase.auth.getSession();
      const user = authSession?.user;
      if (!user) return;

      // Fetch widgets where user is owner
      const { data: ownedWidgets } = await supabase
        .from("widget_configurations")
        .select("id")
        .eq("owner_user_id", user.id);

      // Fetch widgets where user is a support agent
      const { data: agentWidgets } = await supabase
        .from("support_agents")
        .select("widget_id")
        .eq("user_id", user.id);

      // Fetch widgets where user is assigned via user_widget_assignments
      const { data: assignedWidgets } = await supabase
        .from("user_widget_assignments")
        .select("widget_id")
        .eq("user_id", user.id);

      // Combine widget IDs
      const widgetIds: string[] = [];
      if (ownedWidgets) {
        widgetIds.push(...ownedWidgets.map(w => w.id));
      }
      if (agentWidgets) {
        agentWidgets.forEach((agent) => {
          if (!widgetIds.includes(agent.widget_id)) {
            widgetIds.push(agent.widget_id);
          }
        });
      }
      if (assignedWidgets) {
        assignedWidgets.forEach((assignment) => {
          if (!widgetIds.includes(assignment.widget_id)) {
            widgetIds.push(assignment.widget_id);
          }
        });
      }

      if (widgetIds.length === 0) return;

      let query = supabase
        .from("support_sessions")
        .select(
          `
          *,
          widget_configurations!inner(id, domain, widget_title),
          chat_conversations(source_domain, created_at)
        `,
        )
        .in("widget_id", widgetIds);

      if (sessionId) {
        query = query.eq("id", sessionId);
      } else if (conversationId) {
        query = query.eq("conversation_id", conversationId);
      }

      const { data, error } = await query.single();

      if (error) {
        console.error("[SupportDashboard] Direct fetch error:", error);
        toast({
          title: "Session Not Found",
          description: "The support session from the email link could not be found.",
          variant: "destructive",
        });
        window.history.replaceState({}, "", "/support-dashboard");
        return;
      }

      if (data) {
        console.log("[SupportDashboard] Direct fetch succeeded:", data.id);
        setSelectedSession(data);
        handleJoinSession(data);

        // Add to sessions list if not already there
        setSessions((prev) => {
          const exists = prev.some((s) => s.id === data.id);
          return exists ? prev : [data, ...prev];
        });

        toast({
          title: "Support Request Opened",
          description: `Viewing conversation from ${data.chat_conversations?.source_domain || "Unknown"}`,
        });

        window.history.replaceState({}, "", "/support-dashboard");
      }
    } catch (error) {
      console.error("[SupportDashboard] Exception in direct fetch:", error);
      toast({
        title: "Error",
        description: "Failed to load support session",
        variant: "destructive",
      });
      window.history.replaceState({}, "", "/support-dashboard");
    }
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, "destructive" | "default" | "secondary"> = {
      pending: "destructive",
      active: "default",
      resolved: "secondary",
    };
    return <Badge variant={variants[status] || "outline"}>{status}</Badge>;
  };

  // Generate a short ID for display (first 6 characters)
  const getShortId = (id: string) => id.slice(0, 6).toUpperCase();

  const getTimeDisplay = (session: SupportSession) => {
    if (session.status === "resolved" && session.resolved_at) {
      return `Resolved ${new Date(session.resolved_at).toLocaleString()}`;
    }
    if (session.status === "active" && session.joined_at) {
      const duration = Math.floor((Date.now() - new Date(session.joined_at).getTime()) / 1000 / 60);
      return `Active for ${duration}m`;
    }
    const waiting = Math.floor((Date.now() - new Date(session.created_at).getTime()) / 1000 / 60);
    return `Waiting ${waiting}m`;
  };

  const handleJoinSession = async (session: SupportSession) => {
    if (session.status === "pending") {
      try {
        const {
          data: { session: authSession },
        } = await supabase.auth.getSession();
        if (!authSession) {
          toast({
            title: "Authentication Required",
            description: "Please log in to join this session",
            variant: "destructive",
          });
          return;
        }

        const response = await supabase.functions.invoke("join-support-session", {
          body: { sessionId: session.id },
          headers: {
            Authorization: `Bearer ${authSession.access_token}`,
          },
        });

        if (response.error) {
          console.error("Error joining session:", response.error);
          toast({
            title: "Failed to Join Session",
            description: response.error.message || "An error occurred while joining the session",
            variant: "destructive",
          });
          return;
        }

        setSelectedSession(session);
        setDrawerOpen(false); // Close drawer on mobile
        fetchSessions();
      } catch (error) {
        console.error("Error joining session:", error);
        toast({
          title: "Error",
          description: "An unexpected error occurred",
          variant: "destructive",
        });
      }
    } else {
      setSelectedSession(session);
      setDrawerOpen(false); // Close drawer on mobile
    }
  };

  const filteredSessions = (status: string) => {
    return sessions.filter((s) => s.status === status);
  };

  // Search handlers
  const handleSearchSelectSession = async (sessionId: string, conversationId: string) => {
    const matchedSession = sessions.find(s => s.id === sessionId);
    if (matchedSession) {
      setSelectedSession(matchedSession);
      setSelectedTicket(null);
      // If session is pending, join it
      if (matchedSession.status === "pending") {
        await handleJoinSession(matchedSession);
      }
    } else {
      // Try to fetch directly
      await fetchSessionDirectly(sessionId, conversationId);
    }
  };

  const handleSearchSelectTicket = (ticketId: string) => {
    setSelectedTicket(ticketId);
    setSelectedSession(null);
    setActiveTab("tickets");
  };

  if (planFeatures.loading || accessLoading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }

  // Show empty state only for users who have no widget access at all
  // Support agents should always see the dashboard, even if widgets array is temporarily empty
  const isAgentOnly = widgets.length === 0 && !ownedWidgetIds.size && !assignedWidgetIds.size;
  if (!hasAnyAccess && !isAdmin && isAgentOnly) {
    return (
      <div className="min-h-screen bg-background p-6">
        <Card className="max-w-md mx-auto mt-20">
          <CardContent className="pt-6 text-center">
            <Headphones className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-semibold mb-2">No Widgets Available</h3>
            <p className="text-muted-foreground mb-4">
              You don't have access to any widgets yet. If you were invited as a support agent, please wait a moment while your access is being set up.
            </p>
            <div className="flex gap-2 justify-center">
              <Button variant="outline" onClick={() => window.location.reload()}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const sessionListContent = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b">
        <Select value={selectedWidget} onValueChange={setSelectedWidget}>
          <SelectTrigger>
            <SelectValue placeholder="All Widgets" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Widgets</SelectItem>
            {widgets.map((widget) => (
              <SelectItem key={widget.id} value={widget.id}>
                {widget.widget_title || widget.domain}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
        <TabsList className="mx-4 mt-4 w-[calc(100%-2rem)] grid grid-cols-4">
          <TabsTrigger value="pending" className="text-xs relative">
            Pending ({filteredSessions("pending").length})
            {filteredSessions("pending").length > 0 && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-destructive opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-destructive"></span>
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="active" className="text-xs">
            Active ({filteredSessions("active").length})
          </TabsTrigger>
          <TabsTrigger value="resolved" className="text-xs">
            Resolved ({filteredSessions("resolved").length})
          </TabsTrigger>
          <TabsTrigger value="tickets" className="text-xs">
            <Ticket className="h-3 w-3 mr-1" />
            Tickets
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="flex-1 flex flex-col mt-0 overflow-hidden min-h-0">
          <ScrollArea className="flex-1 overflow-auto">
            {filteredSessions("pending").map((session) => (
              <Card
                key={session.id}
                className={`m-3 cursor-pointer transition-colors hover:bg-accent border-l-4 border-l-destructive relative group ${
                  selectedSession?.id === session.id ? "border-primary bg-accent" : ""
                }`}
                onClick={() => handleJoinSession(session)}
              >
                <div className="absolute top-2 right-2 flex gap-1">
                  {isReopenedSession(session) ? (
                    <Badge variant="secondary" className="bg-amber-500 text-white animate-pulse">
                      <RefreshCw className="h-3 w-3 mr-1" />
                      REOPENED
                    </Badge>
                  ) : (
                    <Badge variant="destructive" className="animate-pulse">
                      NEW
                    </Badge>
                  )}
                </div>
                <CardHeader className="pb-2">
                  <div className="flex justify-between items-start pr-16">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px] px-1.5">
                        #{getShortId(session.conversation_id)}
                      </Badge>
                      <CardTitle className="text-sm truncate max-w-[180px]" title={session.chat_conversations?.source_domain || session.widget_configurations?.domain}>
                        {session.chat_conversations?.source_domain || 
                          session.widget_configurations?.domain ||
                          "Unknown Source"}
                      </CardTitle>
                    </div>
                    {getStatusBadge(session.status)}
                  </div>
                  {session.user_email && (
                    <p className="text-xs font-medium text-primary truncate mt-1">
                      {session.user_email}
                    </p>
                  )}
                  <CardDescription className="text-xs group-hover:text-accent-foreground">
                    {session.widget_configurations?.widget_title || session.widget_configurations?.domain || "Widget"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground group-hover:text-accent-foreground">
                    <Clock className="h-3 w-3" />
                    {getTimeDisplay(session)}
                  </div>
                </CardContent>
              </Card>
            ))}
            {filteredSessions("pending").length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <MessageSquare className="h-12 w-12 mb-2 opacity-50" />
                <p>No pending requests</p>
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="active" className="flex-1 flex flex-col mt-0 overflow-hidden min-h-0">
          <ScrollArea className="flex-1 overflow-auto">
            {filteredSessions("active").map((session) => (
              <Card
                key={session.id}
                className={`m-3 cursor-pointer transition-colors hover:bg-accent group relative ${
                  selectedSession?.id === session.id ? "border-primary" : ""
                } ${(session.unread_count ?? 0) > 0 ? "border-l-4 border-l-orange-500" : ""}`}
                onClick={() => handleJoinSession(session)}
              >
                {(session.unread_count ?? 0) > 0 && (
                  <div className="absolute top-2 right-2">
                    <Badge variant="secondary" className="bg-orange-500 text-white hover:bg-orange-600">
                      {session.unread_count} new
                    </Badge>
                  </div>
                )}
                <CardHeader className="pb-2">
                  <div className={`flex justify-between items-start ${(session.unread_count ?? 0) > 0 ? "pr-16" : ""}`}>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px] px-1.5">
                        #{getShortId(session.conversation_id)}
                      </Badge>
                      <CardTitle className="text-sm truncate max-w-[180px]" title={session.chat_conversations?.source_domain || session.widget_configurations?.domain}>
                        {session.chat_conversations?.source_domain || 
                          session.widget_configurations?.domain ||
                          "Unknown Source"}
                      </CardTitle>
                    </div>
                    {getStatusBadge(session.status)}
                  </div>
                  {session.user_email && (
                    <p className="text-xs font-medium text-primary truncate mt-1">
                      {session.user_email}
                    </p>
                  )}
                  <CardDescription className="text-xs group-hover:text-accent-foreground">
                    {session.widget_configurations?.widget_title || session.widget_configurations?.domain || "Widget"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground group-hover:text-accent-foreground">
                    <Clock className="h-3 w-3" />
                    {getTimeDisplay(session)}
                  </div>
                </CardContent>
              </Card>
            ))}
            {filteredSessions("active").length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <MessageSquare className="h-12 w-12 mb-2 opacity-50" />
                <p>No active conversations</p>
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="resolved" className="flex-1 flex flex-col mt-0 overflow-hidden min-h-0">
          <ScrollArea className="flex-1 overflow-auto">
            {filteredSessions("resolved").map((session) => (
              <Card
                key={session.id}
                className={`m-3 cursor-pointer transition-colors hover:bg-accent group ${
                  selectedSession?.id === session.id ? "border-primary" : ""
                }`}
                onClick={() => handleJoinSession(session)}
              >
                <CardHeader className="pb-2">
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px] px-1.5">
                        #{getShortId(session.conversation_id)}
                      </Badge>
                      <CardTitle className="text-sm truncate max-w-[180px]" title={session.chat_conversations?.source_domain || session.widget_configurations?.domain}>
                        {session.chat_conversations?.source_domain || 
                          session.widget_configurations?.domain ||
                          "Unknown Source"}
                      </CardTitle>
                    </div>
                    {getStatusBadge(session.status)}
                  </div>
                  {session.user_email && (
                    <p className="text-xs font-medium text-primary truncate mt-1">
                      {session.user_email}
                    </p>
                  )}
                  <CardDescription className="text-xs group-hover:text-accent-foreground">
                    {session.widget_configurations?.widget_title || session.widget_configurations?.domain || "Widget"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground group-hover:text-accent-foreground">
                    <Clock className="h-3 w-3" />
                    {getTimeDisplay(session)}
                  </div>
                </CardContent>
              </Card>
            ))}
            {filteredSessions("resolved").length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <MessageSquare className="h-12 w-12 mb-2 opacity-50" />
                <p>No resolved sessions</p>
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="tickets" className="flex-1 flex flex-col mt-0 overflow-hidden min-h-0">
          <ScrollArea className="flex-1 overflow-auto">
            <div className="p-3">
              <TicketManagement
                widgetId={selectedWidget === "all" ? undefined : selectedWidget}
                onTicketSelect={(ticketId) => {
                  setSelectedTicket(ticketId);
                  setSelectedSession(null);
                  setDrawerOpen(false);
                }}
                selectedTicketId={selectedTicket}
              />
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );

  return (
    <>
      <SEOHead
        title="Support Desk - ZeroHassle AI"
        description="Manage live chat support sessions and customer tickets."
        noIndex={true}
      />
      <div className="h-screen flex flex-col">
      {/* Push Notification Banner - shows if not subscribed */}
      <PushNotificationBanner />
      
      <div className="sticky top-0 z-30 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg md:text-xl font-bold whitespace-nowrap">Support</h1>
            {/* Show session/ticket identifier when viewing */}
            {selectedSession && (
              <Badge variant="outline" className="font-mono text-xs shrink-0">
                #{getShortId(selectedSession.conversation_id)}
              </Badge>
            )}
          </div>
          {/* Show client info or default subtitle */}
          {selectedSession ? (
            <p className="text-xs md:text-sm text-muted-foreground truncate">
              {selectedSession.user_email || selectedSession.chat_conversations?.source_domain || 'Anonymous visitor'}
            </p>
          ) : selectedTicket ? (
            <p className="text-xs md:text-sm text-muted-foreground">Viewing ticket</p>
          ) : (
            <p className="text-xs md:text-sm text-muted-foreground hidden sm:block">Manage support requests</p>
          )}
        </div>
        
        {/* Desktop search bar */}
        {!isMobile && (
          <SupportSearchBar
            widgetIds={widgets.map(w => w.id)}
            isAdmin={isAdmin}
            selectedWidgetId={selectedWidget}
            onSelectSession={handleSearchSelectSession}
            onSelectTicket={handleSearchSelectTicket}
          />
        )}
        
        <div className="flex items-center gap-1 md:gap-2 shrink-0">
          {/* Mobile search icon */}
          {isMobile && (
            <SupportSearchBar
              widgetIds={widgets.map(w => w.id)}
              isAdmin={isAdmin}
              selectedWidgetId={selectedWidget}
              onSelectSession={handleSearchSelectSession}
              onSelectTicket={handleSearchSelectTicket}
              isMobile
            />
          )}
          
          {/* Home button - only for owners and assigned users who can access dashboard */}
          {canAccessDashboard && (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => navigate("/widget")}
              title="Widget Dashboard"
            >
              <Home className="h-4 w-4" />
            </Button>
          )}
          <ThemeToggle />
          {isMobile && (
            <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
              <DrawerTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9">
                  <Menu className="h-4 w-4" />
                </Button>
              </DrawerTrigger>
              <DrawerContent className="h-[85vh]">
                {sessionListContent}
              </DrawerContent>
            </Drawer>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={() => navigate("/settings")}
            title="Settings"
          >
            <Settings className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="hidden sm:flex"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate("/");
            }}
          >
            <LogOut className="h-4 w-4 mr-2" />
            Log out
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="sm:hidden h-9 w-9"
            onClick={async () => {
              await supabase.auth.signOut();
              navigate("/");
            }}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {!isMobile && <div className="w-96 border-r flex flex-col">{sessionListContent}</div>}
        <div className="flex-1">
          {selectedSession ? (
            <LiveChatInterface
              sessionId={selectedSession.id}
              conversationId={selectedSession.conversation_id}
              widgetId={selectedSession.widget_configurations?.id}
              onResolve={() => {
                setSelectedSession(null);
                // Immediate fetch
                fetchSessions();
                // Delayed fetch to catch database propagation
                setTimeout(() => {
                  fetchSessions();
                }, 1000);
              }}
              onBack={() => setSelectedSession(null)}
              onTicketSelect={(ticketId) => {
                setSelectedSession(null);
                setSelectedTicket(ticketId);
              }}
              onConversationSelect={(conversationId) => {
                // Find session by conversation ID and navigate to it
                const matchedSession = sessions.find(s => s.conversation_id === conversationId);
                if (matchedSession) {
                  setSelectedSession(matchedSession);
                } else {
                  // Try to fetch directly if not in current list
                  fetchSessionDirectly(null, conversationId);
                }
              }}
              onReassign={() => fetchSessions()}
            />
          ) : selectedTicket ? (
            <TicketDetailView ticketId={selectedTicket} onBack={() => setSelectedTicket(null)} />
          ) : (
            <SupportDashboardInsights 
              widgetIds={widgets.map(w => w.id)}
              pendingCount={filteredSessions("pending").length}
              onViewPending={() => {
                setActiveTab("pending");
                if (isMobile) {
                  setDrawerOpen(true);
                }
              }}
              selectedWidgetId={selectedWidget}
            />
          )}
        </div>
      </div>
    </div>
    </>
  );
};
