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
import { MessageSquare, ArrowLeft, Search, Calendar, Filter, Download } from "lucide-react";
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

interface ChatConversation {
  id: string;
  created_at: string;
  human_requested: boolean;
  human_requested_at: string | null;
  source_domain: string | null;
  widget_id: string | null;
  widget_title?: string | null;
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

export default function AdminChatLogs() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const scopedWidgetId = searchParams.get('widget');
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null);
  const [conversationMessages, setConversationMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedForAnalysis, setSelectedForAnalysis] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [scopedWidgetTitle, setScopedWidgetTitle] = useState<string | null>(null);
  const [allowedDomains, setAllowedDomains] = useState<string[] | null>(null);
  const [showNonAllowlisted, setShowNonAllowlisted] = useState(false);
  const pageSize = 50;
  const { toast } = useToast();

  // Load allowlist + widget title when scoped by ?widget=
  useEffect(() => {
    let cancelled = false;
    if (!scopedWidgetId) {
      setAllowedDomains(null);
      setScopedWidgetTitle(null);
      return;
    }
    (async () => {
      const [{ data: allow }, { data: w }] = await Promise.all([
        supabase.rpc('get_widget_allowlisted_domains', { _widget_id: scopedWidgetId }),
        supabase.from('widget_configurations').select('widget_title, domain').eq('id', scopedWidgetId).maybeSingle(),
      ]);
      if (cancelled) return;
      setAllowedDomains(((allow as string[] | null) || []));
      setScopedWidgetTitle(w?.widget_title || w?.domain || null);
    })();
    return () => { cancelled = true; };
  }, [scopedWidgetId]);

  useEffect(() => {
    fetchConversations();
  }, [currentPage, statusFilter, searchQuery, scopedWidgetId, allowedDomains, showNonAllowlisted]);

  const fetchConversations = async () => {
    try {
      setLoading(true);

      // Build query
      let query = supabase
        .from('chat_conversations')
        .select('id, created_at, human_requested, human_requested_at, source_domain, widget_id', { count: 'exact' });

      // Scope to a specific widget when ?widget= is set
      if (scopedWidgetId) {
        query = query.eq('widget_id', scopedWidgetId);
        const variants = (allowedDomains || []).flatMap(d => [d, `www.${d}`]);
        if (!showNonAllowlisted && allowedDomains !== null && variants.length > 0) {
          query = query.in('source_domain', variants);
        }
      }

      // Apply status filter
      if (statusFilter === 'human_requested') {
        query = query.eq('human_requested', true);
      } else if (statusFilter === 'ai_only') {
        query = query.eq('human_requested', false);
      }

      // Apply search filter
      if (searchQuery.trim()) {
        query = query.or(`id.ilike.%${searchQuery}%,source_domain.ilike.%${searchQuery}%`);
      }

      // Apply pagination
      const from = (currentPage - 1) * pageSize;
      const to = from + pageSize - 1;
      query = query.range(from, to).order('created_at', { ascending: false });

      const { data: convData, error: convError, count } = await query;

      if (convError) throw convError;

      // Calculate total pages
      if (count) {
        setTotalPages(Math.ceil(count / pageSize));
      }

      // Fetch widget info and message counts for each conversation
      const conversationsWithDetails = await Promise.all(
        (convData || []).map(async (conv) => {
          // Get widget info if widget_id exists
          let widgetInfo: { widget_title: string | null; domain: string } | null = null;
          if (conv.widget_id) {
            const { data: widget } = await supabase
              .from('widget_configurations')
              .select('widget_title, domain')
              .eq('id', conv.widget_id)
              .maybeSingle();
            widgetInfo = widget;
          }

          // Get message count
          const { count: msgCount } = await supabase
            .from('chat_messages')
            .select('id', { count: 'exact', head: true })
            .eq('conversation_id', conv.id);

          return {
            ...conv,
            widget_title: widgetInfo?.widget_title,
            widget_domain: widgetInfo?.domain,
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

  return (
    <>
      <SEOHead
        title="Chat Logs - ZeroHassle AI Admin"
        description="View and analyze all chat conversations across widgets."
        noIndex={true}
      />
      <div className="min-h-screen bg-background p-6">
      <div className="container mx-auto max-w-7xl">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => navigate('/admin/users')}
                  className="mr-2"
                >
                  <ArrowLeft className="w-5 h-5" />
                </Button>
                <MessageSquare className="w-6 h-6 text-primary" />
                <CardTitle className="text-3xl">Chat Logs</CardTitle>
              </div>
            </div>
            <CardDescription>
              {scopedWidgetId
                ? `Scoped to widget: ${scopedWidgetTitle || scopedWidgetId} — showing only conversations from currently whitelisted domains${allowedDomains && allowedDomains.length > 0 ? ` (${allowedDomains.join(', ')})` : ''}.`
                : 'View all conversations across all widgets'}
            </CardDescription>
            {scopedWidgetId && (
              <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  id="show-non-allowlisted"
                  checked={showNonAllowlisted}
                  onCheckedChange={(v) => setShowNonAllowlisted(Boolean(v))}
                />
                <label htmlFor="show-non-allowlisted" className="cursor-pointer">
                  Show non-whitelisted / historical domains
                </label>
                <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={() => navigate('/admin/chat-logs')}>
                  Clear widget scope
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent>
            <ChatAnalytics 
              selectedConversationIds={selectedForAnalysis}
              allConversations={conversations}
            />


            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-4 mb-6">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search by conversation ID or domain..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="pl-10"
                />
              </div>
              <Select value={statusFilter} onValueChange={(value) => {
                setStatusFilter(value);
                setCurrentPage(1);
              }}>
                <SelectTrigger className="w-[200px]">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Conversations</SelectItem>
                  <SelectItem value="human_requested">Human Requested</SelectItem>
                  <SelectItem value="ai_only">AI Only</SelectItem>
                </SelectContent>
              </Select>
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

                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12"></TableHead>
                        <TableHead>Date & Time</TableHead>
                        <TableHead>Domain</TableHead>
                        <TableHead>Widget</TableHead>
                        <TableHead>Messages</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {conversations.map((conv) => (
                        <TableRow key={conv.id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedForAnalysis.includes(conv.id)}
                              onCheckedChange={() => toggleSelection(conv.id)}
                            />
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {new Date(conv.created_at).toLocaleString()}
                          </TableCell>
                          <TableCell>{conv.source_domain || 'Unknown'}</TableCell>
                          <TableCell>
                            {conv.widget_title || conv.widget_domain || 'N/A'}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{conv.message_count}</Badge>
                          </TableCell>
                          <TableCell>
                            {conv.human_requested ? (
                              <Badge className="bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200">
                                Human Requested
                              </Badge>
                            ) : (
                              <Badge variant="secondary">AI Only</Badge>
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

                {/* Pagination */}
                <div className="flex items-center justify-between mt-6">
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
