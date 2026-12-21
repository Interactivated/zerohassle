import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MessageSquare, ArrowLeft, Search, Filter, Download, FileDown, Calendar, Clock, User, Sparkles, X, ShieldCheck } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { startOfDay, startOfWeek, subDays, subWeeks } from "date-fns";
import { SupportNotificationBadge } from "@/components/SupportNotificationBadge";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatAnalytics } from "@/components/ChatAnalytics";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { format } from "date-fns";
import { useWidgetAccess } from "@/hooks/useWidgetAccess";

interface ChatConversation {
  id: string;
  created_at: string;
  human_requested: boolean;
  human_requested_at: string | null;
  source_domain: string | null;
  widget_id: string | null;
  widget_title?: string;
  widget_domain?: string;
  message_count: number;
}

interface ChatMessage {
  id: string;
  role: string;
  content: string;
  created_at: string;
  is_human_agent: boolean | null;
}

export default function StoreAdminChatLogs() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialWidgetParam = searchParams.get('widget') || 'all';
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [widgetFilter, setWidgetFilter] = useState(initialWidgetParam);
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null);
  const [conversationMessages, setConversationMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedForAnalysis, setSelectedForAnalysis] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const pageSize = 50;
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);
  const [activeQuickFilter, setActiveQuickFilter] = useState<string | null>(null);
  const [allowedDomains, setAllowedDomains] = useState<string[] | null>(null);
  const [showNonAllowlisted, setShowNonAllowlisted] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);
  const { toast } = useToast();

  // Use unified widget access hook
  const { widgets: accessibleWidgets, isLoading: accessLoading, hasAnyAccess } = useWidgetAccess();

  // Transform accessible widgets to the expected format
  const widgets = accessibleWidgets.map(w => ({
    id: w.id,
    widget_title: w.widget_title || '',
    domain: w.domain
  }));

  // No redirect - we'll show an empty state instead to preserve browser history

  // If a ?widget=<id> was passed but user has no access to it, fall back to "all"
  useEffect(() => {
    if (accessLoading || widgets.length === 0) return;
    if (widgetFilter !== 'all' && !widgets.some(w => w.id === widgetFilter)) {
      setWidgetFilter('all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessLoading, widgets.length]);


  // Fetch the currently-whitelisted domain list for the active widget filter.
  // When "All Widgets" is selected we union the allowlists across every widget the user can access.
  useEffect(() => {
    let cancelled = false;
    const loadAllowlist = async () => {
      if (accessLoading || widgets.length === 0) return;
      const targetWidgetIds = widgetFilter === 'all' ? widgets.map(w => w.id) : [widgetFilter];
      try {
        const results = await Promise.all(
          targetWidgetIds.map(async (wid) => {
            const { data, error } = await supabase.rpc('get_widget_allowlisted_domains', { _widget_id: wid });
            if (error) {
              console.warn('[chat-logs] allowlist rpc error for', wid, error);
              return [] as string[];
            }
            return (data as string[] | null) || [];
          })
        );
        if (cancelled) return;
        const merged = Array.from(new Set(results.flat().filter(Boolean)));
        setAllowedDomains(merged);
      } catch (e) {
        console.error('[chat-logs] failed to load allowlist', e);
        if (!cancelled) setAllowedDomains([]);
      }
    };
    loadAllowlist();
    return () => { cancelled = true; };
  }, [accessLoading, widgets.length, widgetFilter]);

  // Fetch conversations when widgets are loaded
  useEffect(() => {
    if (!accessLoading && widgets.length > 0) {
      fetchConversations();
    }
  }, [accessLoading, widgets.length, currentPage, statusFilter, widgetFilter, searchQuery, dateFrom, dateTo, allowedDomains, showNonAllowlisted]);

  const fetchConversations = async () => {
    try {
      setLoading(true);

      const widgetIds = widgetFilter === 'all' 
        ? widgets.map(w => w.id)
        : [widgetFilter];

      // Build the allowlisted source_domain list. We include both the bare
      // host and its www. variant so old rows stored either way still match.
      const allowlistVariants = (allowedDomains || []).flatMap(d => [d, `www.${d}`]);
      const applyAllowlist = !showNonAllowlisted && (allowedDomains !== null) && allowlistVariants.length > 0;

      const buildBaseQuery = () => {
        let q = supabase
          .from('chat_conversations')
          .select('id, created_at, human_requested, human_requested_at, source_domain, widget_id', { count: 'exact' })
          .in('widget_id', widgetIds);

        if (statusFilter === 'human_requested') q = q.eq('human_requested', true);
        else if (statusFilter === 'ai_only') q = q.eq('human_requested', false);

        if (searchQuery.trim()) {
          q = q.or(`id.ilike.%${searchQuery}%,source_domain.ilike.%${searchQuery}%`);
        }
        if (dateFrom) q = q.gte('created_at', dateFrom.toISOString());
        if (dateTo) {
          const endOfDay = new Date(dateTo);
          endOfDay.setHours(23, 59, 59, 999);
          q = q.lte('created_at', endOfDay.toISOString());
        }
        return q;
      };

      // Main (visible) query
      let query = buildBaseQuery();
      if (applyAllowlist) {
        query = query.in('source_domain', allowlistVariants);
      }
      const from = (currentPage - 1) * pageSize;
      const to = from + pageSize - 1;
      query = query.range(from, to).order('created_at', { ascending: false });

      const { data: convData, error: convError, count } = await query;
      if (convError) throw convError;

      if (count !== null && count !== undefined) {
        setTotalPages(Math.max(1, Math.ceil(count / pageSize)));
      }

      // Compute how many rows are hidden by the allowlist filter (for the info line)
      if (applyAllowlist) {
        let countQuery = supabase
          .from('chat_conversations')
          .select('id', { count: 'exact', head: true })
          .in('widget_id', widgetIds);
        if (statusFilter === 'human_requested') countQuery = countQuery.eq('human_requested', true);
        else if (statusFilter === 'ai_only') countQuery = countQuery.eq('human_requested', false);
        if (searchQuery.trim()) countQuery = countQuery.or(`id.ilike.%${searchQuery}%,source_domain.ilike.%${searchQuery}%`);
        if (dateFrom) countQuery = countQuery.gte('created_at', dateFrom.toISOString());
        if (dateTo) {
          const endOfDay = new Date(dateTo);
          endOfDay.setHours(23, 59, 59, 999);
          countQuery = countQuery.lte('created_at', endOfDay.toISOString());
        }
        const { count: totalCount } = await countQuery;
        setHiddenCount(Math.max(0, (totalCount || 0) - (count || 0)));
      } else {
        setHiddenCount(0);
      }

      const conversationsWithDetails = await Promise.all(
        (convData || []).map(async (conv) => {
          const widget = widgets.find(w => w.id === conv.widget_id);
          const { count: msgCount } = await supabase
            .from('chat_messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', conv.id);
          return {
            ...conv,
            widget_title: widget?.widget_title,
            widget_domain: widget?.domain,
            message_count: msgCount || 0,
          };
        })
      );

      setConversations(conversationsWithDetails);
    } catch (error) {
      console.error('Error fetching conversations:', error);
      toast({
        title: "Error",
        description: "Failed to load chat logs",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };


  const fetchConversationMessages = async (conversationId: string) => {
    try {
      setLoadingMessages(true);
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });

      if (error) throw error;

      setConversationMessages(data || []);
    } catch (error) {
      console.error('Error fetching messages:', error);
      toast({
        title: "Error",
        description: "Failed to load conversation messages",
        variant: "destructive",
      });
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleViewConversation = (conversationId: string) => {
    setSelectedConversation(conversationId);
    fetchConversationMessages(conversationId);
  };

  const exportConversation = (conversation: ChatConversation) => {
    const messages = conversationMessages;
    let text = `Conversation ID: ${conversation.id}\n`;
    text += `Domain: ${conversation.source_domain || 'Unknown'}\n`;
    text += `Created: ${new Date(conversation.created_at).toLocaleString()}\n`;
    text += `Human Support Requested: ${conversation.human_requested ? 'Yes' : 'No'}\n`;
    text += `\n--- Messages ---\n\n`;

    messages.forEach(msg => {
      const role = msg.is_human_agent ? 'Human Agent' : (msg.role === 'user' ? 'Visitor' : 'AI');
      text += `[${new Date(msg.created_at).toLocaleString()}] ${role}:\n${msg.content}\n\n`;
    });

    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversation-${conversation.id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast({
      title: "Exported",
      description: "Conversation exported successfully",
    });
  };

  const exportAllToCSV = () => {
    if (conversations.length === 0) {
      toast({
        title: "No Data",
        description: "No conversations to export",
        variant: "destructive",
      });
      return;
    }

    const headers = ['Date', 'Time', 'Domain', 'Widget', 'Messages', 'Status', 'Human Requested'];
    const rows = conversations.map(conv => [
      new Date(conv.created_at).toLocaleDateString(),
      new Date(conv.created_at).toLocaleTimeString(),
      conv.source_domain || 'Unknown',
      conv.widget_title || conv.widget_domain || 'N/A',
      conv.message_count.toString(),
      conv.human_requested ? 'Human Requested' : 'AI Only',
      conv.human_requested ? 'Yes' : 'No'
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-logs-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast({
      title: "Exported",
      description: `${conversations.length} conversations exported to CSV`,
    });
  };

  const clearDateFilters = () => {
    setDateFrom(undefined);
    setDateTo(undefined);
    setCurrentPage(1);
  };

  const applyQuickFilter = (filter: string) => {
    const now = new Date();
    
    if (activeQuickFilter === filter) {
      // Toggle off if clicking the same filter
      setActiveQuickFilter(null);
      setDateFrom(undefined);
      setDateTo(undefined);
      setStatusFilter('all');
      setCurrentPage(1);
      return;
    }
    
    setActiveQuickFilter(filter);
    setCurrentPage(1);
    
    switch (filter) {
      case 'today':
        setDateFrom(startOfDay(now));
        setDateTo(now);
        break;
      case 'yesterday': {
        const yesterday = subDays(now, 1);
        setDateFrom(startOfDay(yesterday));
        setDateTo(startOfDay(now));
        break;
      }
      case 'this-week':
        setDateFrom(startOfWeek(now, { weekStartsOn: 1 }));
        setDateTo(now);
        break;
      case 'last-7-days':
        setDateFrom(subDays(now, 7));
        setDateTo(now);
        break;
      case 'last-30-days':
        setDateFrom(subDays(now, 30));
        setDateTo(now);
        break;
      case 'human-requested':
        setStatusFilter('human_requested');
        setDateFrom(undefined);
        setDateTo(undefined);
        break;
      case 'ai-only':
        setStatusFilter('ai_only');
        setDateFrom(undefined);
        setDateTo(undefined);
        break;
    }
  };

  const clearAllFilters = () => {
    setActiveQuickFilter(null);
    setDateFrom(undefined);
    setDateTo(undefined);
    setStatusFilter('all');
    setWidgetFilter('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const hasActiveFilters = activeQuickFilter || dateFrom || dateTo || statusFilter !== 'all' || widgetFilter !== 'all' || searchQuery;

  const toggleSelection = (conversationId: string) => {
    setSelectedForAnalysis(prev => 
      prev.includes(conversationId)
        ? prev.filter(id => id !== conversationId)
        : [...prev, conversationId]
    );
  };

  const selectAll = () => {
    if (selectedForAnalysis.length === conversations.length) {
      setSelectedForAnalysis([]);
    } else {
      setSelectedForAnalysis(conversations.map(c => c.id));
    }
  };

  if (accessLoading) {
    return (
      <div className="min-h-screen bg-background p-6 flex items-center justify-center">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (widgets.length === 0) {
    return (
      <div className="min-h-screen bg-background p-6">
        <Card className="max-w-md mx-auto mt-20">
          <CardContent className="pt-6 text-center">
            <MessageSquare className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="text-lg font-semibold mb-2">No Widgets Available</h3>
            <p className="text-muted-foreground mb-4">
              You need to create a widget first to view chat logs.
            </p>
            <Button onClick={() => navigate('/widget')}>
              Go to Widget Dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      <SEOHead
        title="Chat Logs - ZeroHassle AI"
        description="View and export your chat conversation history and analytics."
        noIndex={true}
      />
      <div className="min-h-screen bg-background p-3 sm:p-4 md:p-6">
      <div className="w-full max-w-full">
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => navigate('/widget-config')}
                  className="shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </Button>
                <MessageSquare className="w-5 h-5 sm:w-6 sm:h-6 text-primary shrink-0" />
                <CardTitle className="text-xl sm:text-2xl md:text-3xl truncate">My Chat Logs</CardTitle>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <SupportNotificationBadge />
                <Button onClick={exportAllToCSV} variant="outline" size="sm" className="gap-2">
                  <FileDown className="w-4 h-4" />
                  <span className="hidden sm:inline">Export to CSV</span>
                  <span className="sm:hidden">Export</span>
                </Button>
              </div>
            </div>
            <CardDescription className="mt-1">
              View and analyze conversations from your widgets
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChatAnalytics 
              selectedConversationIds={selectedForAnalysis}
              allConversations={conversations}
            />

            {/* Allowlist scope notice + toggle */}
            {allowedDomains !== null && (
              <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
                <div className="flex items-start gap-2 text-xs sm:text-sm text-muted-foreground">
                  <ShieldCheck className="w-4 h-4 mt-0.5 text-primary shrink-0" />
                  <div>
                    {allowedDomains.length === 0 ? (
                      <span>No domains are currently whitelisted for this widget. Add one under widget settings to scope Chat Logs.</span>
                    ) : (
                      <>
                        <span>
                          Scoped to currently whitelisted {allowedDomains.length === 1 ? 'domain' : 'domains'}:{' '}
                          <span className="font-medium text-foreground">{allowedDomains.join(', ')}</span>.
                        </span>
                        {!showNonAllowlisted && hiddenCount > 0 && (
                          <span className="ml-1">
                            {hiddenCount} conversation{hiddenCount === 1 ? '' : 's'} from other domains (sandbox, staging, historical) hidden.
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs sm:text-sm shrink-0 cursor-pointer">
                  <Switch checked={showNonAllowlisted} onCheckedChange={(v) => { setShowNonAllowlisted(v); setCurrentPage(1); }} />
                  <span>Show non-whitelisted</span>
                </label>
              </div>
            )}



            {/* Filters */}
            <div className="space-y-4 mb-6">
              {/* Search and dropdowns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="relative sm:col-span-2 lg:col-span-2">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by ID or domain..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="pl-10 w-full"
                  />
                </div>
                
                <Select value={widgetFilter} onValueChange={(value) => {
                  setWidgetFilter(value);
                  setCurrentPage(1);
                }}>
                  <SelectTrigger className="w-full">
                    <Filter className="w-4 h-4 mr-2 shrink-0" />
                    <SelectValue placeholder="Widget" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Widgets</SelectItem>
                    {widgets.map(w => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.widget_title || w.domain}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={statusFilter} onValueChange={(value) => {
                  setStatusFilter(value);
                  setCurrentPage(1);
                }}>
                  <SelectTrigger className="w-full">
                    <Filter className="w-4 h-4 mr-2 shrink-0" />
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Conversations</SelectItem>
                    <SelectItem value="human_requested">Human Requested</SelectItem>
                    <SelectItem value="ai_only">AI Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Quick Filters */}
              <div className="flex flex-wrap gap-2 items-center">
                <span className="text-sm text-muted-foreground mr-1 hidden sm:inline">Quick filters:</span>
                
                <Badge
                  variant={activeQuickFilter === 'today' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/10 transition-colors"
                  onClick={() => applyQuickFilter('today')}
                >
                  <Clock className="w-3 h-3 mr-1" />
                  Today
                </Badge>
                
                <Badge
                  variant={activeQuickFilter === 'yesterday' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/10 transition-colors"
                  onClick={() => applyQuickFilter('yesterday')}
                >
                  Yesterday
                </Badge>
                
                <Badge
                  variant={activeQuickFilter === 'this-week' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/10 transition-colors"
                  onClick={() => applyQuickFilter('this-week')}
                >
                  This Week
                </Badge>
                
                <Badge
                  variant={activeQuickFilter === 'last-7-days' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/10 transition-colors hidden sm:inline-flex"
                  onClick={() => applyQuickFilter('last-7-days')}
                >
                  Last 7 Days
                </Badge>
                
                <Badge
                  variant={activeQuickFilter === 'last-30-days' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-primary/10 transition-colors hidden sm:inline-flex"
                  onClick={() => applyQuickFilter('last-30-days')}
                >
                  Last 30 Days
                </Badge>

                <div className="hidden sm:block h-4 w-px bg-border mx-1" />
                
                <Badge
                  variant={activeQuickFilter === 'human-requested' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-orange-100 dark:hover:bg-orange-900/30 transition-colors border-orange-200 dark:border-orange-800"
                  onClick={() => applyQuickFilter('human-requested')}
                >
                  <User className="w-3 h-3 mr-1" />
                  Human Requested
                </Badge>
                
                <Badge
                  variant={activeQuickFilter === 'ai-only' ? 'default' : 'outline'}
                  className="cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors border-blue-200 dark:border-blue-800"
                  onClick={() => applyQuickFilter('ai-only')}
                >
                  <Sparkles className="w-3 h-3 mr-1" />
                  AI Only
                </Badge>

                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearAllFilters}
                    className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3 h-3 mr-1" />
                    Clear All
                  </Button>
                )}
              </div>

              {/* Date Range Filter */}
              <div className="flex flex-wrap gap-2 items-center">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full sm:w-auto min-w-[140px] justify-start text-left font-normal">
                      <Calendar className="mr-2 h-4 w-4 shrink-0" />
                      <span className="truncate">{dateFrom ? format(dateFrom, 'PP') : 'From date'}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <CalendarComponent
                      mode="single"
                      selected={dateFrom}
                      onSelect={(date) => {
                        setDateFrom(date);
                        setActiveQuickFilter(null);
                        setCurrentPage(1);
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>

                <span className="text-muted-foreground text-sm">to</span>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full sm:w-auto min-w-[140px] justify-start text-left font-normal">
                      <Calendar className="mr-2 h-4 w-4 shrink-0" />
                      <span className="truncate">{dateTo ? format(dateTo, 'PP') : 'To date'}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <CalendarComponent
                      mode="single"
                      selected={dateTo}
                      onSelect={(date) => {
                        setDateTo(date);
                        setActiveQuickFilter(null);
                        setCurrentPage(1);
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>

                {(dateFrom || dateTo) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={clearDateFilters}
                    className="text-muted-foreground"
                  >
                    Clear dates
                  </Button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="text-center py-8">Loading conversations...</div>
            ) : conversations.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <MessageSquare className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>No conversations found</p>
              </div>
            ) : (
              <>
                <div className="mb-4 flex items-center gap-2">
                  <Checkbox
                    id="select-all"
                    checked={selectedForAnalysis.length === conversations.length && conversations.length > 0}
                    onCheckedChange={selectAll}
                  />
                  <label htmlFor="select-all" className="text-sm cursor-pointer">
                    Select All ({selectedForAnalysis.length} selected)
                  </label>
                </div>

                {/* Mobile-friendly card view for small screens */}
                <div className="block md:hidden space-y-3">
                  {conversations.map((conv) => (
                    <div key={conv.id} className="border rounded-lg p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={selectedForAnalysis.includes(conv.id)}
                            onCheckedChange={() => toggleSelection(conv.id)}
                          />
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-muted-foreground">
                              {new Date(conv.created_at).toLocaleString()}
                            </p>
                            <p className="text-sm font-medium truncate">
                              {conv.source_domain || 'Unknown domain'}
                            </p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleViewConversation(conv.id)}
                        >
                          View
                        </Button>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className="text-xs">
                          {conv.message_count} msgs
                        </Badge>
                        {conv.human_requested ? (
                          <Badge className="bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200 text-xs">
                            Human
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs">AI</Badge>
                        )}
                        <span className="text-xs text-muted-foreground truncate">
                          {conv.widget_title || conv.widget_domain || 'N/A'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table view */}
                <div className="hidden md:block overflow-x-auto -mx-4 sm:-mx-6">
                  <div className="inline-block min-w-full align-middle px-4 sm:px-6">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-10"></TableHead>
                          <TableHead className="whitespace-nowrap">Date & Time</TableHead>
                          <TableHead>Domain</TableHead>
                          <TableHead>Widget</TableHead>
                          <TableHead className="text-center">Msgs</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="w-20">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {conversations.map((conv) => (
                          <TableRow key={conv.id}>
                            <TableCell className="pr-0">
                              <Checkbox
                                checked={selectedForAnalysis.includes(conv.id)}
                                onCheckedChange={() => toggleSelection(conv.id)}
                              />
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {new Date(conv.created_at).toLocaleString()}
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate">
                              {conv.source_domain || 'Unknown'}
                            </TableCell>
                            <TableCell className="max-w-[150px] truncate">
                              {conv.widget_title || conv.widget_domain || 'N/A'}
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge variant="outline">{conv.message_count}</Badge>
                            </TableCell>
                            <TableCell>
                              {conv.human_requested ? (
                                <Badge className="bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200 whitespace-nowrap">
                                  Human
                                </Badge>
                              ) : (
                                <Badge variant="secondary">AI</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleViewConversation(conv.id)}
                              >
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between mt-6 flex-wrap gap-2">
                  <p className="text-sm text-muted-foreground">
                    Page {currentPage} of {totalPages}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Conversation Detail Dialog */}
      <Dialog open={!!selectedConversation} onOpenChange={(open) => !open && setSelectedConversation(null)}>
        <DialogContent className="max-w-3xl max-h-[80vh]">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle>Conversation Details</DialogTitle>
              {selectedConversation && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const conv = conversations.find(c => c.id === selectedConversation);
                    if (conv) exportConversation(conv);
                  }}
                >
                  <Download className="w-4 h-4 mr-2" />
                  Export
                </Button>
              )}
            </div>
          </DialogHeader>
          <ScrollArea className="h-[500px] pr-4">
            {loadingMessages ? (
              <div className="text-center py-8">Loading messages...</div>
            ) : conversationMessages.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No messages in this conversation
              </div>
            ) : (
              <div className="space-y-4">
                {conversationMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-lg px-4 py-3 ${
                        msg.role === 'user'
                          ? 'bg-primary text-primary-foreground'
                          : msg.is_human_agent
                          ? 'bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100'
                          : 'bg-muted'
                      }`}
                    >
                      <div className="text-xs font-semibold mb-1 opacity-70">
                        {msg.is_human_agent ? '👤 Human Agent' : (msg.role === 'user' ? '👤 Visitor' : '🤖 AI')}
                        <span className="ml-2">
                          {new Date(msg.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="text-sm whitespace-pre-wrap">{msg.content}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
    </>
  );
}
