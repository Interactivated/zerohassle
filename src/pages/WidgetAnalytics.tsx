import { useEffect, useState, lazy, Suspense } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, TrendingUp, Clock, MessageSquare, Users, Bot, UserCheck, FileDown, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { HallucinationMonitor } from "@/components/HallucinationMonitor";

interface AnalyticsMessage {
  conversation_id: string;
  role: string;
  created_at: string;
  is_human_agent?: boolean | null;
}

interface AnalyticsData {
  conversationTrends: { date: string; count: number }[];
  totalConversations: number;
  avgResponseTime: number;
  aiConversations: number;
  humanConversations: number;
  activeConversations: number;
  resolvedConversations: number;
  messagesByRole: { role: string; count: number }[];
}

// Lazy load the charts component (~300KB savings from recharts)
const AnalyticsCharts = lazy(() => import("@/components/AnalyticsCharts"));

const ChartsSkeleton = () => (
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
    <Card className="col-span-1 lg:col-span-2">
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64" />
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-center h-[300px]">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-32" />
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-center h-[300px]">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-40" />
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-center h-[300px]">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
  </div>
);

export default function WidgetAnalytics() {
  const { widgetId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);

  useEffect(() => {
    if (widgetId) {
      fetchAnalytics();
    }
  }, [widgetId]);

  const fetchAnalytics = async () => {
    if (!widgetId) return;
    try {
      setLoading(true);

      // Fetch conversations for this widget
      const { data: conversations, error: convError } = await supabase
        .from("chat_conversations")
        .select("id, created_at, human_requested")
        .eq("widget_id", widgetId)
        .order("created_at", { ascending: true });

      if (convError) throw convError;

      // Fetch messages for these conversations
      const conversationIds = conversations?.map(c => c.id) || [];
      const { data: messages, error: msgError } = await supabase
        .from("chat_messages")
        .select("id, created_at, role, conversation_id, is_human_agent")
        .in("conversation_id", conversationIds)
        .order("created_at", { ascending: true });

      if (msgError) throw msgError;

      // Fetch support sessions
      const { data: sessions, error: sessError } = await supabase
        .from("support_sessions")
        .select("*")
        .eq("widget_id", widgetId);

      if (sessError) throw sessError;

      // Process data
      const conversationTrends = processConversationTrends(conversations || []);
      const avgResponseTime = calculateAvgResponseTime(messages || []);
      const messagesByRole = processMessagesByRole(messages || []);

      const aiConversations = conversations?.filter(c => !c.human_requested).length || 0;
      const humanConversations = conversations?.filter(c => c.human_requested).length || 0;
      const activeConversations = sessions?.filter(s => s.status === "active").length || 0;
      const resolvedConversations = sessions?.filter(s => s.status === "resolved").length || 0;

      setAnalytics({
        conversationTrends,
        totalConversations: conversations?.length || 0,
        avgResponseTime,
        aiConversations,
        humanConversations,
        activeConversations,
        resolvedConversations,
        messagesByRole,
      });
    } catch (error) {
      console.error("Error fetching analytics:", error);
      toast({
        title: "Error",
        description: "Failed to load analytics data",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const processConversationTrends = (conversations: Array<{ created_at: string }>) => {
    const trendMap: { [key: string]: number } = {};
    
    conversations.forEach(conv => {
      const date = new Date(conv.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      trendMap[date] = (trendMap[date] || 0) + 1;
    });

    return Object.entries(trendMap)
      .map(([date, count]) => ({ date, count }))
      .slice(-30); // Last 30 days
  };

  const calculateAvgResponseTime = (messages: AnalyticsMessage[]) => {
    const conversationGroups: { [key: string]: AnalyticsMessage[] } = {};
    messages.forEach(msg => {
      if (!conversationGroups[msg.conversation_id]) {
        conversationGroups[msg.conversation_id] = [];
      }
      conversationGroups[msg.conversation_id].push(msg);
    });

    let totalResponseTime = 0;
    let responseCount = 0;

    Object.values(conversationGroups).forEach(msgs => {
      for (let i = 1; i < msgs.length; i++) {
        if (msgs[i].role === 'assistant' && msgs[i-1].role === 'user') {
          const responseTime = new Date(msgs[i].created_at).getTime() - new Date(msgs[i-1].created_at).getTime();
          totalResponseTime += responseTime;
          responseCount++;
        }
      }
    });

    return responseCount > 0 ? Math.round(totalResponseTime / responseCount / 1000) : 0; // in seconds
  };

  const processMessagesByRole = (messages: AnalyticsMessage[]) => {
    const roleCounts: { [key: string]: number } = {};
    messages.forEach(msg => {
      const role = msg.role === 'user' ? 'Visitor' : msg.is_human_agent ? 'Human Agent' : 'AI';
      roleCounts[role] = (roleCounts[role] || 0) + 1;
    });

    return Object.entries(roleCounts).map(([role, count]) => ({ role, count }));
  };

  const exportAnalyticsToCSV = () => {
    if (!analytics) {
      toast({
        title: "No Data",
        description: "No analytics data to export",
        variant: "destructive",
      });
      return;
    }

    const summaryData = [
      ['Metric', 'Value'],
      ['Total Conversations', analytics.totalConversations.toString()],
      ['Average Response Time', `${analytics.avgResponseTime}s`],
      ['AI Conversations', analytics.aiConversations.toString()],
      ['Human Conversations', analytics.humanConversations.toString()],
      ['Active Sessions', analytics.activeConversations.toString()],
      ['Resolved Sessions', analytics.resolvedConversations.toString()],
      [''],
      ['Conversation Trends'],
      ['Date', 'Count'],
      ...analytics.conversationTrends.map(t => [t.date, t.count.toString()]),
      [''],
      ['Messages by Role'],
      ['Role', 'Count'],
      ...analytics.messagesByRole.map(m => [m.role, m.count.toString()]),
    ];

    const csvContent = summaryData.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `widget-analytics-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast({
      title: "Exported",
      description: "Analytics data exported to CSV",
    });
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6">
        <Skeleton className="h-8 w-64 mb-6" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-80" />
          ))}
        </div>
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="container mx-auto p-6">
        <p className="text-muted-foreground">No analytics data available.</p>
      </div>
    );
  }

  return (
    <>
      <SEOHead
        title="Analytics Dashboard - ZeroHassle AI"
        description="View conversation trends, response times, and performance metrics for your AI chat widget."
        noIndex={true}
      />
      <div className="container mx-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold">Analytics Dashboard</h1>
            <p className="text-muted-foreground">Conversation insights and performance metrics</p>
          </div>
        </div>
        <Button onClick={exportAnalyticsToCSV} variant="outline" className="gap-2">
          <FileDown className="w-4 h-4" />
          Export to CSV
        </Button>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Conversations</CardTitle>
            <MessageSquare className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{analytics.totalConversations}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Avg Response Time</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{analytics.avgResponseTime}s</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">AI Conversations</CardTitle>
            <Bot className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{analytics.aiConversations}</div>
            <p className="text-xs text-muted-foreground">
              {analytics.totalConversations > 0 
                ? `${Math.round((analytics.aiConversations / analytics.totalConversations) * 100)}% of total`
                : '0% of total'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Human Support</CardTitle>
            <UserCheck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{analytics.humanConversations}</div>
            <p className="text-xs text-muted-foreground">
              {analytics.totalConversations > 0 
                ? `${Math.round((analytics.humanConversations / analytics.totalConversations) * 100)}% of total`
                : '0% of total'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts - Lazy Loaded */}
      <Suspense fallback={<ChartsSkeleton />}>
        <AnalyticsCharts analytics={analytics} />
      </Suspense>

      {/* Hallucination Monitoring */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <HallucinationMonitor widgetId={widgetId!} totalConversations={analytics.totalConversations} />
      </div>
    </div>
    </>
  );
}
