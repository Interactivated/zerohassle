import React, { useEffect, useState, useCallback, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { LazyCalendar } from "@/components/ui/lazy-calendar";
import { format, subDays, startOfDay, endOfDay } from "date-fns";
import { 
  Users, 
  Clock, 
  MessageSquare, 
  TrendingUp, 
  AlertCircle, 
  Bot, 
  Headphones,
  Ticket,
  ChevronRight,
  CalendarIcon
} from "lucide-react";

interface AgentStats {
  id: string;
  name: string;
  email: string;
  activeSessionsCount: number;
  resolvedSessionsCount: number;
  assignedTicketsCount: number;
}

interface DashboardInsights {
  activeAgents: AgentStats[];
  pendingRequests: number;
  activeConversations: number;
  resolvedToday: number;
  avgResponseTime: number;
  aiConversations: number;
  humanConversations: number;
  topRequestTypes: { type: string; count: number }[];
}

interface DateRange {
  from: Date;
  to: Date;
}

interface SupportDashboardInsightsProps {
  widgetIds: string[];
  pendingCount: number;
  onViewPending: () => void;
  selectedWidgetId?: string; // "all" or specific widget ID
}

export const SupportDashboardInsights = ({ 
  widgetIds, 
  pendingCount,
  onViewPending,
  selectedWidgetId = "all"
}: SupportDashboardInsightsProps) => {
  const [insights, setInsights] = useState<DashboardInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<DateRange>({
    from: subDays(new Date(), 7),
    to: new Date()
  });

  // Memoize effective widget IDs to prevent infinite re-renders
  const effectiveWidgetIds = useMemo(() => {
    if (selectedWidgetId === "all") {
      return widgetIds;
    }
    return widgetIds.filter(id => id === selectedWidgetId);
  }, [widgetIds, selectedWidgetId]);

  // Create a stable key for the widget IDs to use in dependencies
  const widgetIdsKey = effectiveWidgetIds.join(',');

  const fetchInsights = useCallback(async () => {
    if (effectiveWidgetIds.length === 0) {
      setLoading(false);
      return;
    }

    setLoading(true);
    
    try {
      const today = startOfDay(new Date());
      const rangeStart = startOfDay(dateRange.from).toISOString();
      const rangeEnd = endOfDay(dateRange.to).toISOString();

      // Fetch support agents for accessible widgets
      const { data: agents } = await supabase
        .from("support_agents")
        .select("id, name, email, user_id, widget_id")
        .in("widget_id", effectiveWidgetIds);

      // Fetch sessions within date range for stats
      const { data: sessions } = await supabase
        .from("support_sessions")
        .select("id, status, admin_user_id, created_at, resolved_at, joined_at, conversation_id")
        .in("widget_id", effectiveWidgetIds)
        .gte("created_at", rangeStart)
        .lte("created_at", rangeEnd);

      // Fetch tickets within date range
      const { data: tickets } = await supabase
        .from("support_tickets")
        .select("id, assigned_agent_id, status, created_at")
        .in("widget_id", effectiveWidgetIds)
        .gte("created_at", rangeStart)
        .lte("created_at", rangeEnd);

      // Get conversation IDs for message lookup
      const conversationIds = sessions?.map(s => s.conversation_id).filter(Boolean) || [];

      // Fetch AI vs human message stats
      const { data: messages } = conversationIds.length > 0 
        ? await supabase
            .from("chat_messages")
            .select("id, role, conversation_id, created_at")
            .in("conversation_id", conversationIds)
            .gte("created_at", rangeStart)
            .lte("created_at", rangeEnd)
        : { data: [] };

      // Calculate agent stats
      const agentStatsMap = new Map<string, AgentStats>();
      
      agents?.forEach(agent => {
        if (!agentStatsMap.has(agent.user_id)) {
          agentStatsMap.set(agent.user_id, {
            id: agent.user_id,
            name: agent.name,
            email: agent.email,
            activeSessionsCount: 0,
            resolvedSessionsCount: 0,
            assignedTicketsCount: 0
          });
        }
      });

      // Count sessions per agent
      sessions?.forEach(session => {
        if (session.admin_user_id && agentStatsMap.has(session.admin_user_id)) {
          const stats = agentStatsMap.get(session.admin_user_id)!;
          if (session.status === "active") {
            stats.activeSessionsCount++;
          } else if (session.status === "resolved") {
            stats.resolvedSessionsCount++;
          }
        }
      });

      // Count tickets per agent
      tickets?.forEach(ticket => {
        if (ticket.assigned_agent_id && agentStatsMap.has(ticket.assigned_agent_id)) {
          const stats = agentStatsMap.get(ticket.assigned_agent_id)!;
          if (ticket.status !== "resolved" && ticket.status !== "closed") {
            stats.assignedTicketsCount++;
          }
        }
      });

      // Calculate resolved today
      const resolvedToday = sessions?.filter(s => 
        s.resolved_at && new Date(s.resolved_at) >= today
      ).length || 0;

      // Calculate average response time (time to first join)
      const responseTimes = sessions
        ?.filter(s => s.joined_at)
        .map(s => {
          const created = new Date(s.created_at).getTime();
          const joined = new Date(s.joined_at!).getTime();
          return (joined - created) / 1000 / 60; // minutes
        }) || [];
      
      const avgResponseTime = responseTimes.length > 0 
        ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
        : 0;

      // Count AI vs human messages
      const aiMessages = messages?.filter(m => m.role === "assistant").length || 0;
      const humanMessages = messages?.filter(m => m.role === "agent").length || 0;

      setInsights({
        activeAgents: Array.from(agentStatsMap.values()).filter(
          a => a.activeSessionsCount > 0 || a.assignedTicketsCount > 0
        ),
        pendingRequests: sessions?.filter(s => s.status === "pending").length || 0,
        activeConversations: sessions?.filter(s => s.status === "active").length || 0,
        resolvedToday,
        avgResponseTime,
        aiConversations: aiMessages,
        humanConversations: humanMessages,
        topRequestTypes: [] // Would need AI analysis for this
      });
    } catch (error) {
      console.error("Error fetching insights:", error);
    } finally {
      setLoading(false);
    }
  }, [widgetIdsKey, dateRange.from, dateRange.to]);

  // Initial fetch and realtime subscriptions
  useEffect(() => {
    if (!widgetIdsKey) {
      setLoading(false);
      return;
    }
    
    fetchInsights();

    // Set up realtime subscriptions for auto-refresh with unique channel names
    const channelSuffix = `${widgetIdsKey}-${Date.now()}`;
    
    const sessionsChannel = supabase
      .channel(`insights-sessions-${channelSuffix}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_sessions'
        },
        () => {
          fetchInsights();
        }
      )
      .subscribe();

    const ticketsChannel = supabase
      .channel(`insights-tickets-${channelSuffix}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_tickets'
        },
        () => {
          fetchInsights();
        }
      )
      .subscribe();

    const messagesChannel = supabase
      .channel(`insights-messages-${channelSuffix}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages'
        },
        () => {
          fetchInsights();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sessionsChannel);
      supabase.removeChannel(ticketsChannel);
      supabase.removeChannel(messagesChannel);
    };
  }, [widgetIdsKey, fetchInsights]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!insights) {
    return null;
  }

  const totalAgents = insights.activeAgents.length;
  const totalConversationMins = insights.aiConversations + insights.humanConversations;
  const aiPercentage = totalConversationMins > 0 
    ? Math.round((insights.aiConversations / totalConversationMins) * 100) 
    : 0;

  return (
    <ScrollArea className="h-full">
      <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 max-w-full overflow-hidden">
        {/* Date Range Filter */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Dashboard Insights</h2>
            <p className="text-sm text-muted-foreground">
              {selectedWidgetId === "all" ? "All widgets" : "Selected widget"} statistics
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-9">
                  <CalendarIcon className="h-4 w-4 mr-2" />
                  <span className="hidden sm:inline">
                    {format(dateRange.from, "MMM d")} - {format(dateRange.to, "MMM d, yyyy")}
                  </span>
                  <span className="sm:hidden">
                    {format(dateRange.from, "M/d")} - {format(dateRange.to, "M/d")}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <div className="p-3 space-y-3">
                  <div className="flex gap-2 flex-wrap">
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setDateRange({ from: subDays(new Date(), 7), to: new Date() })}
                    >
                      Last 7 days
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setDateRange({ from: subDays(new Date(), 30), to: new Date() })}
                    >
                      Last 30 days
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setDateRange({ from: subDays(new Date(), 90), to: new Date() })}
                    >
                      Last 90 days
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">From</p>
                      <LazyCalendar
                        mode="single"
                        selected={dateRange.from}
                        onSelect={(date) => date && setDateRange(prev => ({ ...prev, from: date }))}
                        disabled={(date) => date > new Date() || date > dateRange.to}
                        initialFocus
                      />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">To</p>
                      <LazyCalendar
                        mode="single"
                        selected={dateRange.to}
                        onSelect={(date) => date && setDateRange(prev => ({ ...prev, to: date }))}
                        disabled={(date) => date > new Date() || date < dateRange.from}
                      />
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {/* New Requests Alert - Important for mobile */}
        {pendingCount > 0 && (
          <Card className="border-destructive bg-destructive/5 cursor-pointer hover:bg-destructive/10 transition-colors" onClick={onViewPending}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <AlertCircle className="h-6 w-6 text-destructive" />
                    <span className="absolute -top-1 -right-1 flex h-3 w-3">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-destructive opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-destructive"></span>
                    </span>
                  </div>
                  <div>
                    <p className="font-semibold text-destructive">
                      {pendingCount} New Request{pendingCount > 1 ? 's' : ''} Waiting
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Tap to view and respond
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <Card>
            <CardContent className="p-3 sm:p-4">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted-foreground mb-1">
                <MessageSquare className="h-4 w-4 flex-shrink-0" />
                <span className="text-xs truncate">Active Chats</span>
              </div>
              <p className="text-xl sm:text-2xl font-bold">{insights.activeConversations}</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 sm:p-4">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted-foreground mb-1">
                <TrendingUp className="h-4 w-4 flex-shrink-0" />
                <span className="text-xs truncate">Resolved Today</span>
              </div>
              <p className="text-xl sm:text-2xl font-bold">{insights.resolvedToday}</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 sm:p-4">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted-foreground mb-1">
                <Clock className="h-4 w-4 flex-shrink-0" />
                <span className="text-xs truncate">Avg Response</span>
              </div>
              <p className="text-xl sm:text-2xl font-bold">{insights.avgResponseTime}m</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3 sm:p-4">
              <div className="flex items-center gap-1.5 sm:gap-2 text-muted-foreground mb-1">
                <Users className="h-4 w-4 flex-shrink-0" />
                <span className="text-xs truncate">Active Agents</span>
              </div>
              <p className="text-xl sm:text-2xl font-bold">{totalAgents}</p>
            </CardContent>
          </Card>
        </div>

        {/* AI vs Human Conversations */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Bot className="h-4 w-4" />
              AI vs Agent Messages
            </CardTitle>
            <CardDescription className="text-xs">
              Distribution of messages by source
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-primary" />
                  <span>AI Responses</span>
                </div>
                <span className="font-medium">{insights.aiConversations}</span>
              </div>
              <div className="w-full bg-muted rounded-full h-2">
                <div 
                  className="bg-primary h-2 rounded-full transition-all" 
                  style={{ width: `${aiPercentage}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <Headphones className="h-4 w-4 text-secondary-foreground" />
                  <span>Agent Responses</span>
                </div>
                <span className="font-medium">{insights.humanConversations}</span>
              </div>
              <div className="w-full bg-muted rounded-full h-2">
                <div 
                  className="bg-secondary h-2 rounded-full transition-all" 
                  style={{ width: `${100 - aiPercentage}%` }}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Agent Activity */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Users className="h-4 w-4" />
              Agent Activity
            </CardTitle>
            <CardDescription className="text-xs">
              Current workload per agent
            </CardDescription>
          </CardHeader>
          <CardContent>
            {insights.activeAgents.length > 0 ? (
              <div className="space-y-3">
                {insights.activeAgents.map(agent => (
                  <div 
                    key={agent.id} 
                    className="flex items-center justify-between gap-2 p-3 rounded-lg bg-muted/50"
                  >
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      <div className="h-8 w-8 flex-shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                        <span className="text-xs font-medium text-primary">
                          {agent.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{agent.name}</p>
                        <p className="text-xs text-muted-foreground truncate">{agent.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                      <Badge variant="outline" className="text-xs px-1.5 sm:px-2">
                        <MessageSquare className="h-3 w-3 mr-0.5 sm:mr-1" />
                        {agent.activeSessionsCount}
                      </Badge>
                      <Badge variant="secondary" className="text-xs px-1.5 sm:px-2">
                        <Ticket className="h-3 w-3 mr-0.5 sm:mr-1" />
                        {agent.assignedTicketsCount}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground">
                <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">No agents currently active</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Summary Stats */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Quick Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Pending Requests</span>
                <Badge variant={insights.pendingRequests > 0 ? "destructive" : "secondary"}>
                  {insights.pendingRequests}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Active Chats</span>
                <Badge variant="default">{insights.activeConversations}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">AI Handled</span>
                <span className="font-medium">{aiPercentage}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Resolved Today</span>
                <span className="font-medium text-green-600">{insights.resolvedToday}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </ScrollArea>
  );
};
