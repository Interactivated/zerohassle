import { useState, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Search, X, MessageSquare, Ticket, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface SearchResult {
  type: "session" | "ticket";
  id: string;
  title: string;
  subtitle: string;
  status: string;
  email?: string;
  widgetName?: string;
  conversationId?: string;
  matchContext?: string;
}

interface SupportSearchBarProps {
  widgetIds: string[];
  isAdmin: boolean;
  selectedWidgetId?: string;
  onSelectSession: (sessionId: string, conversationId: string) => void;
  onSelectTicket: (ticketId: string) => void;
  className?: string;
  isMobile?: boolean;
}

export const SupportSearchBar = ({
  widgetIds,
  isAdmin,
  selectedWidgetId,
  onSelectSession,
  onSelectTicket,
  className,
  isMobile = false,
}: SupportSearchBarProps) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        if (isMobile) setShowMobileSearch(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isMobile]);

  // Focus input when mobile search opens
  useEffect(() => {
    if (showMobileSearch && inputRef.current) {
      inputRef.current.focus();
    }
  }, [showMobileSearch]);

  const performSearch = async (searchQuery: string) => {
    if (!searchQuery.trim() || searchQuery.length < 2) {
      setResults([]);
      return;
    }

    setIsSearching(true);
    const searchResults: SearchResult[] = [];
    const searchLower = searchQuery.toLowerCase();

    try {
      // Determine which widgets to search
      const widgetsToSearch = selectedWidgetId && selectedWidgetId !== "all" 
        ? [selectedWidgetId] 
        : widgetIds;

      if (widgetsToSearch.length === 0) {
        setResults([]);
        setIsSearching(false);
        return;
      }

      // Search sessions (active + resolved)
      const { data: sessions } = await supabase
        .from("support_sessions")
        .select(`
          id, conversation_id, status, user_email, created_at,
          widget_configurations(id, domain, widget_title),
          chat_conversations(source_domain)
        `)
        .in("widget_id", widgetsToSearch)
        .in("status", ["active", "resolved"])
        .order("created_at", { ascending: false })
        .limit(100);

      // Search through sessions for matches
      if (sessions) {
        for (const session of sessions) {
          const widgetName = session.widget_configurations?.widget_title || 
                            session.widget_configurations?.domain || "";
          const email = session.user_email || "";
          const domain = session.chat_conversations?.source_domain || "";
          const conversationId = session.conversation_id || "";
          const shortId = conversationId.slice(0, 6).toUpperCase();

          // Check if basic fields match
          const basicMatch = 
            email.toLowerCase().includes(searchLower) ||
            widgetName.toLowerCase().includes(searchLower) ||
            domain.toLowerCase().includes(searchLower) ||
            shortId.toLowerCase().includes(searchLower) ||
            conversationId.toLowerCase().includes(searchLower);

          if (basicMatch) {
            searchResults.push({
              type: "session",
              id: session.id,
              conversationId: session.conversation_id,
              title: `#${shortId}`,
              subtitle: email || domain || "Anonymous",
              status: session.status,
              email: email || undefined,
              widgetName: widgetName || undefined,
            });
          }
        }
      }

      // Search messages for content matches (limit to avoid performance issues)
      if (sessions && sessions.length > 0) {
        const conversationIds = sessions.map(s => s.conversation_id);
        
        const { data: messages } = await supabase
          .from("chat_messages")
          .select("conversation_id, content")
          .in("conversation_id", conversationIds)
          .ilike("content", `%${searchQuery}%`)
          .limit(50);

        if (messages) {
          const matchedConversations = new Set(messages.map(m => m.conversation_id));
          
          for (const session of sessions) {
            if (matchedConversations.has(session.conversation_id)) {
              // Check if already added via basic match
              const alreadyAdded = searchResults.some(
                r => r.type === "session" && r.id === session.id
              );
              
              if (!alreadyAdded) {
                const widgetName = session.widget_configurations?.widget_title || 
                                  session.widget_configurations?.domain || "";
                const email = session.user_email || "";
                const domain = session.chat_conversations?.source_domain || "";
                const shortId = session.conversation_id.slice(0, 6).toUpperCase();
                
                // Find matching message snippet
                const matchingMsg = messages.find(m => m.conversation_id === session.conversation_id);
                const matchContext = matchingMsg?.content?.substring(0, 80) + "...";

                searchResults.push({
                  type: "session",
                  id: session.id,
                  conversationId: session.conversation_id,
                  title: `#${shortId}`,
                  subtitle: email || domain || "Anonymous",
                  status: session.status,
                  email: email || undefined,
                  widgetName: widgetName || undefined,
                  matchContext,
                });
              }
            }
          }
        }
      }

      // Search tickets
      const { data: tickets } = await supabase.functions.invoke("get-support-tickets", {
        body: { widgetId: selectedWidgetId !== "all" ? selectedWidgetId : undefined }
      });

      if (tickets?.tickets) {
        for (const ticket of tickets.tickets) {
          const ticketNumber = ticket.ticket_number || "";
          const subject = ticket.subject || "";
          const description = ticket.description || "";
          const email = ticket.visitor_email || "";

          const ticketMatch = 
            ticketNumber.toLowerCase().includes(searchLower) ||
            subject.toLowerCase().includes(searchLower) ||
            description.toLowerCase().includes(searchLower) ||
            email.toLowerCase().includes(searchLower);

          if (ticketMatch) {
            searchResults.push({
              type: "ticket",
              id: ticket.id,
              title: ticket.ticket_number,
              subtitle: ticket.subject,
              status: ticket.status,
              email: email || undefined,
              matchContext: description.toLowerCase().includes(searchLower) 
                ? description.substring(0, 80) + "..." 
                : undefined,
            });
          }
        }
      }

      setResults(searchResults.slice(0, 20)); // Limit results
    } catch (error) {
      console.error("[SupportSearchBar] Search error:", error);
    } finally {
      setIsSearching(false);
    }
  };

  const handleInputChange = (value: string) => {
    setQuery(value);
    setIsOpen(true);

    // Debounce search
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      performSearch(value);
    }, 300);
  };

  const handleSelect = (result: SearchResult) => {
    if (result.type === "session" && result.conversationId) {
      onSelectSession(result.id, result.conversationId);
    } else if (result.type === "ticket") {
      onSelectTicket(result.id);
    }
    setQuery("");
    setResults([]);
    setIsOpen(false);
    setShowMobileSearch(false);
  };

  const handleClear = () => {
    setQuery("");
    setResults([]);
    inputRef.current?.focus();
  };

  const getStatusBadge = (status: string, type: "session" | "ticket") => {
    if (type === "session") {
      const variants: Record<string, "default" | "secondary" | "destructive"> = {
        active: "default",
        resolved: "secondary",
        pending: "destructive",
      };
      return <Badge variant={variants[status] || "outline"} className="text-[10px]">{status}</Badge>;
    } else {
      const colors: Record<string, string> = {
        open: "bg-blue-500",
        in_progress: "bg-yellow-500",
        resolved: "bg-green-500",
        closed: "bg-muted",
      };
      return (
        <Badge variant="outline" className={cn("text-[10px]", colors[status])}>
          {status.replace("_", " ")}
        </Badge>
      );
    }
  };

  // Mobile: show icon button that expands to search
  if (isMobile) {
    if (!showMobileSearch) {
      return (
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={() => setShowMobileSearch(true)}
          title="Search"
        >
          <Search className="h-4 w-4" />
        </Button>
      );
    }

    return (
      <div 
        ref={containerRef}
        className="fixed inset-x-0 top-0 z-50 bg-background border-b p-3 shadow-lg"
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              ref={inputRef}
              placeholder="Search chats, tickets, users..."
              value={query}
              onChange={(e) => handleInputChange(e.target.value)}
              className="pl-9 pr-8"
              autoFocus
            />
            {query && (
              <button
                onClick={handleClear}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setShowMobileSearch(false);
              setQuery("");
              setResults([]);
            }}
          >
            Cancel
          </Button>
        </div>

        {/* Results dropdown for mobile */}
        {isOpen && (query.length >= 2 || results.length > 0) && (
          <div className="mt-2 bg-popover border rounded-md shadow-lg max-h-[60vh] overflow-hidden">
            <ScrollArea className="max-h-[60vh]">
              {isSearching ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : results.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground text-sm">
                  {query.length >= 2 ? "No results found" : "Type at least 2 characters"}
                </div>
              ) : (
                <div className="py-1">
                  {results.map((result) => (
                    <button
                      key={`${result.type}-${result.id}`}
                      className="w-full px-3 py-2 text-left hover:bg-accent flex items-start gap-3"
                      onClick={() => handleSelect(result)}
                    >
                      <div className="mt-0.5">
                        {result.type === "session" ? (
                          <MessageSquare className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <Ticket className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-medium">{result.title}</span>
                          {getStatusBadge(result.status, result.type)}
                        </div>
                        <p className="text-sm text-muted-foreground truncate">{result.subtitle}</p>
                        {result.email && result.email !== result.subtitle && (
                          <p className="text-xs text-muted-foreground truncate">{result.email}</p>
                        )}
                        {result.matchContext && (
                          <p className="text-xs text-muted-foreground/70 truncate italic mt-1">
                            "{result.matchContext}"
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
        )}
      </div>
    );
  }

  // Desktop: inline search bar
  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          ref={inputRef}
          placeholder="Search chats, tickets, users..."
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => setIsOpen(true)}
          className="pl-9 pr-8 w-64"
        />
        {query && (
          <button
            onClick={handleClear}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Results dropdown */}
      {isOpen && (query.length >= 2 || results.length > 0) && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-md shadow-lg z-50 max-h-[400px] overflow-hidden">
          <ScrollArea className="max-h-[400px]">
            {isSearching ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : results.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground text-sm">
                {query.length >= 2 ? "No results found" : "Type at least 2 characters"}
              </div>
            ) : (
              <div className="py-1">
                {results.map((result) => (
                  <button
                    key={`${result.type}-${result.id}`}
                    className="w-full px-3 py-2 text-left hover:bg-accent flex items-start gap-3"
                    onClick={() => handleSelect(result)}
                  >
                    <div className="mt-0.5">
                      {result.type === "session" ? (
                        <MessageSquare className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <Ticket className="h-4 w-4 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-medium">{result.title}</span>
                        {getStatusBadge(result.status, result.type)}
                        {result.widgetName && (
                          <span className="text-xs text-muted-foreground truncate max-w-[100px]">
                            {result.widgetName}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground truncate">{result.subtitle}</p>
                      {result.email && result.email !== result.subtitle && (
                        <p className="text-xs text-muted-foreground truncate">{result.email}</p>
                      )}
                      {result.matchContext && (
                        <p className="text-xs text-muted-foreground/70 truncate italic mt-1">
                          "{result.matchContext}"
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      )}
    </div>
  );
};
