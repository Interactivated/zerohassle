import { useState, useEffect, useRef, useMemo } from "react";
import type { Database } from "@/integrations/supabase/types";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getErrorMessage, isNonEmptyString } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Send, Check, Sparkles, ChevronDown, ChevronUp, FileText, Paperclip, Ticket, MessageSquare, Bot, User, Wrench, History, ArrowRight, UserPlus, Wand2, AlertTriangle, X, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import ReactMarkdown from "react-markdown";
import { useToast } from "@/hooks/use-toast";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { normalizeMessageContent } from "@/utils/messageNormalizer";
import { useAuthSession } from "@/hooks/useAuthSession";

interface Message {
  id: string;
  role: string;
  content: string;
  is_human_agent: boolean;
  agent_user_id: string | null;
  agent_name?: string;
  created_at: string;
  attachment_url?: string;
  attachment_name?: string;
  attachment_type?: string;
  attachment_size?: number;
}

type ChatMessageRow = Database["public"]["Tables"]["chat_messages"]["Row"];

/** Database rows use null for "not set"; the chat UI works with undefined. */
const toMessage = (row: ChatMessageRow, agentName?: string): Message => ({
  id: row.id,
  role: row.role,
  content: row.content,
  is_human_agent: row.is_human_agent ?? false,
  agent_user_id: row.agent_user_id,
  agent_name: agentName,
  created_at: row.created_at,
  attachment_url: row.attachment_url ?? undefined,
  attachment_name: row.attachment_name ?? undefined,
  attachment_type: row.attachment_type ?? undefined,
  attachment_size: row.attachment_size ?? undefined,
});

interface LiveChatInterfaceProps {
  sessionId: string;
  conversationId: string;
  widgetId?: string;
  onResolve: () => void;
  onBack?: () => void;
  onTicketSelect?: (ticketId: string) => void;
  onConversationSelect?: (conversationId: string) => void;
  onReassign?: () => void;
}

/** A ticket linked to the conversation, as listed in the side panel. */
interface RelatedTicket {
  id: string;
  ticket_number: string;
  status: string;
  subject: string;
  created_at: string;
}

interface AssignableAgent {
  user_id: string;
  name: string;
  email: string;
}

export const LiveChatInterface = ({ sessionId, conversationId, widgetId, onResolve, onBack, onTicketSelect, onConversationSelect, onReassign }: LiveChatInterfaceProps) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [agentToolsOpen, setAgentToolsOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [aiAnalysisOpen, setAiAnalysisOpen] = useState(true);
  const [sessionNotesOpen, setSessionNotesOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [sessionNotes, setSessionNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [relatedTicketsOpen, setRelatedTicketsOpen] = useState(false);
  const [relatedTickets, setRelatedTickets] = useState<RelatedTicket[]>([]);
  const [assignedAgentName, setAssignedAgentName] = useState<string | null>(null);
  const [sessionStatus, setSessionStatus] = useState<string>("pending");
  const [otherChatsOpen, setOtherChatsOpen] = useState(false);
  const [otherChats, setOtherChats] = useState<Array<{
    id: string;
    conversation_id: string;
    created_at: string;
    status: string;
    assigned_to: string;
    message_count: number;
  }>>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<Array<{
    id: string;
    action: string;
    from_agent_name: string | null;
    to_agent_name: string | null;
    assigned_by_name: string | null;
    created_at: string;
    notes: string | null;
  }>>([]);
  const [availableAgents, setAvailableAgents] = useState<AssignableAgent[]>([]);
  const [reassigning, setReassigning] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presenceChannelRef = useRef<RealtimeChannel | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLElement | null>(null);
  const isAtBottomRef = useRef(true);
  const lastSeenCountRef = useRef(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { user } = useAuthSession();
  const currentUserId = user?.id;
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<null | { draft: string; sources: Array<{ title: string; url: string | null }>; crisis: boolean; agentNote?: string }>(null);
  const [draftText, setDraftText] = useState("");
  const [sourcesOpen, setSourcesOpen] = useState(false);

  useEffect(() => {
    console.log('[LiveChat] Fetching messages for conversation:', conversationId);
    fetchMessages();
    fetchSessionNotes();
    fetchRelatedTickets();
    fetchSessionAgent();
    fetchOtherChats();
    fetchAssignmentHistory();
    if (widgetId) {
      fetchAvailableAgents(widgetId);
    }
    
    // Mark messages as read when viewing
    markMessagesAsRead();

    // Subscribe to new messages
    console.log('[LiveChat] Setting up realtime subscription for conversation:', conversationId);
    const channel = supabase
      .channel(`admin-conv:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        async (payload) => {
          console.log('[LiveChat] New message received via realtime:', payload.new);
          const newMsg = payload.new as Message;
          
          // Fetch agent name if needed
          if (newMsg.agent_user_id) {
            const { data: agent } = await supabase
              .from('support_agents')
              .select('name')
              .eq('user_id', newMsg.agent_user_id)
              .single();
            
            newMsg.agent_name = agent?.name;
          }
          
          // Deduplicate: only add if message ID doesn't already exist
          setMessages(prev => {
            if (prev.some(m => m.id === newMsg.id)) {
              console.log('[LiveChat] Skipping duplicate message:', newMsg.id);
              return prev;
            }
            return [...prev, newMsg];
          });
        }
      )
      .subscribe((status) => {
        console.log('[LiveChat] Subscription status:', status);
      });

    // Set up broadcast channel for typing indicator (using broadcast instead of presence for better compatibility)
    const typingChannel = supabase.channel(`typing-broadcast:${conversationId}`);
    
    presenceChannelRef.current = typingChannel;
    
    typingChannel.subscribe((status, err) => {
      console.log('[LiveChat] Typing channel status:', status, err ? `Error: ${err.message}` : '');
      if (status === 'SUBSCRIBED') {
        console.log('[LiveChat] Typing broadcast channel subscribed successfully');
      } else if (status === 'CHANNEL_ERROR') {
        console.error('[LiveChat] Typing channel error');
      }
    });

    return () => {
      console.log('[LiveChat] Cleaning up realtime subscription');

      // Best-effort: ensure visitor UI doesn't get stuck in "viewing"
      try {
        presenceChannelRef.current?.send({
          type: 'broadcast',
          event: 'typing',
          payload: { agentViewing: false, agentTyping: false }
        });
      } catch {
        // ignore
      }

      supabase.removeChannel(channel);
      if (presenceChannelRef.current) {
        supabase.removeChannel(presenceChannelRef.current);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [conversationId]);

  // Track actual agent activity (focus + scroll)
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolling(true);
      
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      
      scrollTimeoutRef.current = setTimeout(() => {
        setIsScrolling(false);
      }, 2000);
    };

    const scrollArea = scrollAreaRef.current;
    if (scrollArea) {
      scrollArea.addEventListener('scroll', handleScroll);
      return () => {
        scrollArea.removeEventListener('scroll', handleScroll);
      };
    }
  }, []);

  // Update viewing status based on actual activity using broadcast
  useEffect(() => {
    if (!presenceChannelRef.current) return;

    const pageActive =
      typeof document === "undefined"
        ? true
        : document.visibilityState === "visible" && document.hasFocus();

    const isActive = pageActive && (isInputFocused || isScrolling);

    // Send broadcast for viewing status
    presenceChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { agentViewing: isActive, agentTyping: false },
    });

    console.log("[LiveChat] Activity broadcast - active:", isActive);
  }, [isInputFocused, isScrolling]);

  // Resolve and watch the Radix ScrollArea viewport to track bottom-anchoring.
  useEffect(() => {
    const root = scrollAreaRef.current;
    if (!root) return;
    const viewport = root.querySelector<HTMLElement>('[data-radix-scroll-area-viewport]');
    if (!viewport) return;
    viewportRef.current = viewport;

    const checkAtBottom = () => {
      const threshold = 80;
      const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      const atBottom = distance <= threshold;
      isAtBottomRef.current = atBottom;
      if (atBottom && unreadCount !== 0) {
        setUnreadCount(0);
        lastSeenCountRef.current = messages.length;
      }
    };

    viewport.addEventListener('scroll', checkAtBottom, { passive: true });
    checkAtBottom();
    return () => viewport.removeEventListener('scroll', checkAtBottom);
  }, [messages.length, unreadCount]);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const viewport = viewportRef.current;
    if (viewport) {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior });
    } else if (scrollRef.current) {
      scrollRef.current.scrollIntoView({ behavior });
    }
    isAtBottomRef.current = true;
    setUnreadCount(0);
    lastSeenCountRef.current = messages.length;
  };

  // Reset unread tracking when switching conversations and jump to latest.
  useEffect(() => {
    setUnreadCount(0);
    lastSeenCountRef.current = 0;
    isAtBottomRef.current = true;
    // Defer to next frame so messages have rendered.
    const t = setTimeout(() => scrollToBottom('auto'), 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // React to new messages: auto-scroll if at bottom or sender is current agent;
  // otherwise bump the unread counter.
  useEffect(() => {
    if (messages.length === 0) {
      lastSeenCountRef.current = 0;
      return;
    }

    const prevCount = lastSeenCountRef.current;
    const newCount = messages.length - prevCount;

    if (newCount > 0 && prevCount > 0) {
      const latest = messages[messages.length - 1];
      const sentByThisAgent =
        latest?.is_human_agent && latest?.agent_user_id && latest.agent_user_id === currentUserId;

      if (isAtBottomRef.current || sentByThisAgent) {
        requestAnimationFrame(() => scrollToBottom('smooth'));
        lastSeenCountRef.current = messages.length;
      } else {
        setUnreadCount((c) => c + newCount);
      }
    } else if (prevCount === 0) {
      // First load — snap to bottom without animation.
      requestAnimationFrame(() => scrollToBottom('auto'));
      lastSeenCountRef.current = messages.length;
    }

    // Mark new messages as read when they appear
    markMessagesAsRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  const fetchMessages = async () => {
    console.log('[LiveChat] Fetching messages from database...');

    // Check authentication
    const { data: { session } } = await supabase.auth.getSession();
    console.log('[LiveChat] Auth session:', session ? 'authenticated' : 'NOT authenticated', session?.user?.id);

    const runQuery = () =>
      supabase
        .from("chat_messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(500);

    let { data: messages, error } = await runQuery();

    // Retry once on Postgres statement timeout (57014) – transient planner blowups
    if (error && (error.code === '57014' || /statement timeout/i.test(error.message || ''))) {
      console.warn('[LiveChat] Statement timeout, retrying once...');
      ({ data: messages, error } = await runQuery());
    }

    if (error) {
      console.error('[LiveChat] Error fetching messages:', error);
      toast({
        title: "Error Loading Messages",
        description: error.message || "Failed to load messages. Please refresh the page.",
        variant: "destructive"
      });
      return;
    }

    if (!messages) {
      setMessages([]);
      return;
    }

    // Fetch agent names for messages with agent_user_id
    const agentUserIds = [...new Set(messages.map(m => m.agent_user_id).filter(isNonEmptyString))];
    
    if (agentUserIds.length > 0) {
      const { data: agents } = await supabase
        .from('support_agents')
        .select('user_id, name')
        .in('user_id', agentUserIds);
      
      const agentMap = new Map(agents?.map(a => [a.user_id, a.name]) || []);
      
      const messagesWithNames = messages.map(msg =>
        toMessage(msg, msg.agent_user_id ? agentMap.get(msg.agent_user_id) : undefined)
      );
      
      console.log('[LiveChat] Fetched', messagesWithNames.length, 'messages with agent names');
      setMessages(messagesWithNames);
    } else {
      console.log('[LiveChat] Fetched', messages.length, 'messages');
      setMessages(messages.map(msg => toMessage(msg)));
    }
  };

  const fetchSessionNotes = async () => {
    try {
      const { data, error } = await supabase
        .from('support_sessions')
        .select('agent_notes')
        .eq('id', sessionId)
        .single();

      if (error) {
        console.error('Error fetching notes:', error);
        return;
      }

      if (data?.agent_notes) {
        setSessionNotes(data.agent_notes);
      }
    } catch (error) {
      console.error('Error fetching session notes:', error);
    }
  };

  const fetchSessionAgent = async () => {
    try {
      // First get the session to find the admin_user_id and status
      const { data: sessionData, error: sessionError } = await supabase
        .from('support_sessions')
        .select('admin_user_id, status')
        .eq('id', sessionId)
        .single();

      if (sessionError || !sessionData) {
        console.error('Error fetching session agent info:', sessionError);
        return;
      }

      setSessionStatus(sessionData.status);

      if (!sessionData.admin_user_id) {
        setAssignedAgentName(null);
        return;
      }

      // Try to get agent name from support_agents table
      const { data: agentData, error: agentError } = await supabase
        .from('support_agents')
        .select('name')
        .eq('user_id', sessionData.admin_user_id)
        .maybeSingle();

      if (!agentError && agentData?.name) {
        setAssignedAgentName(agentData.name);
      } else {
        // If not a support agent, this might be the owner - show as Admin
        setAssignedAgentName('Admin');
      }
    } catch (error) {
      console.error('Error in fetchSessionAgent:', error);
    }
  };

  const fetchRelatedTickets = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const params = new URLSearchParams();
      params.append('conversationId', conversationId);

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-support-tickets?${params.toString()}`,
        {
          headers: {
            'Authorization': `Bearer ${session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );

      if (!response.ok) throw new Error('Failed to fetch tickets');
      const result = await response.json();
      setRelatedTickets(result.tickets || []);
    } catch (error) {
      console.error('Error fetching related tickets:', error);
    }
  };

  const fetchOtherChats = async () => {
    try {
      // First, get the visitor_session_id for the current conversation
      const { data: currentConv, error: convError } = await supabase
        .from('chat_conversations')
        .select('visitor_session_id, widget_id')
        .eq('id', conversationId)
        .single();

      if (convError || !currentConv?.visitor_session_id || !currentConv.widget_id) {
        console.log('[LiveChat] Could not get visitor_session_id for other chats');
        return;
      }

      // Find all other conversations from the same visitor
      const { data: otherConversations, error: otherError } = await supabase
        .from('chat_conversations')
        .select('id, created_at')
        .eq('visitor_session_id', currentConv.visitor_session_id)
        .eq('widget_id', currentConv.widget_id)
        .neq('id', conversationId)
        .order('created_at', { ascending: false })
        .limit(10);

      if (otherError || !otherConversations?.length) {
        setOtherChats([]);
        return;
      }

      // Get support sessions for these conversations to find assignment info
      const conversationIds = otherConversations.map(c => c.id);
      const { data: sessions, error: sessionError } = await supabase
        .from('support_sessions')
        .select('id, conversation_id, status, admin_user_id, created_at')
        .in('conversation_id', conversationIds);

      // Get message counts for each conversation
      const { data: messageCounts, error: countError } = await supabase
        .from('chat_messages')
        .select('conversation_id')
        .in('conversation_id', conversationIds);

      const countMap = new Map<string, number>();
      messageCounts?.forEach(m => {
        countMap.set(m.conversation_id, (countMap.get(m.conversation_id) || 0) + 1);
      });

      // Get agent names for sessions with admin_user_id
      const agentIds = [...new Set((sessions ?? []).map(s => s.admin_user_id).filter(isNonEmptyString))];
      const agentMap = new Map<string, string>();
      
      if (agentIds.length > 0) {
        const { data: agents } = await supabase
          .from('support_agents')
          .select('user_id, name')
          .in('user_id', agentIds);
        
        agents?.forEach(a => agentMap.set(a.user_id, a.name));
      }

      // Build the other chats list
      const sessionMap = new Map(sessions?.map(s => [s.conversation_id, s]) || []);
      
      const chats = otherConversations.map(conv => {
        const session = sessionMap.get(conv.id);
        let assignedTo = 'AI Assistant';
        
        if (session?.admin_user_id) {
          assignedTo = agentMap.get(session.admin_user_id) || 'Admin';
        }
        
        return {
          id: conv.id,
          conversation_id: conv.id,
          created_at: conv.created_at,
          status: session?.status || 'ai',
          assigned_to: assignedTo,
          message_count: countMap.get(conv.id) || 0
        };
      });

      setOtherChats(chats);
    } catch (error) {
      console.error('[LiveChat] Error fetching other chats:', error);
    }
  };

  const fetchAssignmentHistory = async () => {
    try {
      const { data, error } = await supabase
        .from('session_assignment_history')
        .select('id, action, from_agent_name, to_agent_name, assigned_by_name, created_at, notes')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) {
        console.error('[LiveChat] Error fetching assignment history:', error);
        return;
      }

      setAssignmentHistory(data || []);
    } catch (error) {
      console.error('[LiveChat] Error fetching assignment history:', error);
    }
  };

  const fetchAvailableAgents = async (wId: string) => {
    try {
      const { data, error } = await supabase.functions.invoke('get-widget-agents', {
        body: { widgetId: wId }
      });

      if (error) throw error;
      setAvailableAgents(data.agents || []);
    } catch (error) {
      console.error('[LiveChat] Error fetching agents:', error);
    }
  };

  const reassignSession = async (agentUserId: string) => {
    setReassigning(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Get current agent info
      const { data: currentSession } = await supabase
        .from('support_sessions')
        .select('admin_user_id, widget_id')
        .eq('id', sessionId)
        .single();

      let currentAgentName: string | null = null;
      if (currentSession?.admin_user_id) {
        const { data: currentAgent } = await supabase
          .from('support_agents')
          .select('name')
          .eq('user_id', currentSession.admin_user_id)
          .maybeSingle();
        currentAgentName = currentAgent?.name || 'Unknown';
      }

      const { data: assignerAgent } = await supabase
        .from('support_agents')
        .select('name')
        .eq('user_id', user.id)
        .maybeSingle();

      // Update session
      const { error } = await supabase
        .from('support_sessions')
        .update({ 
          admin_user_id: agentUserId,
          updated_at: new Date().toISOString()
        })
        .eq('id', sessionId);

      if (error) throw error;

      const agent = availableAgents.find(a => a.user_id === agentUserId);

      // Log assignment history
      await supabase.functions.invoke('log-session-assignment', {
        body: {
          sessionId,
          conversationId,
          widgetId: currentSession?.widget_id || widgetId,
          fromAgentId: currentSession?.admin_user_id,
          fromAgentName: currentAgentName,
          toAgentId: agentUserId,
          toAgentName: agent?.name || 'Unknown',
          assignedById: user.id,
          assignedByName: assignerAgent?.name || user.email?.split('@')[0] || 'Admin',
          action: currentSession?.admin_user_id ? 'reassigned' : 'assigned'
        }
      });

      toast({
        title: "Session Reassigned",
        description: `Reassigned to ${agent?.name || 'agent'}`
      });

      // Refresh data
      fetchAssignmentHistory();
      fetchSessionAgent();
      onReassign?.();
    } catch (error) {
      console.error('Error reassigning:', error);
      toast({
        title: "Error",
        description: "Failed to reassign session",
        variant: "destructive"
      });
    } finally {
      setReassigning(false);
    }
  };

  const markMessagesAsRead = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Mark all user messages in this conversation as read
      const { error } = await supabase
        .from('chat_messages')
        .update({ 
          read_by_agent: true,
          read_at: new Date().toISOString()
        })
        .eq('conversation_id', conversationId)
        .eq('role', 'user')
        .eq('read_by_agent', false);

      if (error) {
        console.error('Error marking messages as read:', error);
      }

      // Reset unread count on the support session
      const { error: sessionError } = await supabase
        .from('support_sessions')
        .update({ unread_count: 0 })
        .eq('id', sessionId);

      if (sessionError) {
        console.error('Error resetting unread count:', sessionError);
      }
    } catch (error) {
      console.error('Error in markMessagesAsRead:', error);
    }
  };

  const saveSessionNotes = async () => {
    setSavingNotes(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error } = await supabase
        .from('support_sessions')
        .update({
          agent_notes: sessionNotes,
          notes_updated_by: user.id,
          notes_updated_at: new Date().toISOString()
        })
        .eq('id', sessionId);

      if (error) throw error;

      toast({
        title: "Notes Saved",
        description: "Session notes have been updated successfully."
      });
    } catch (error) {
      console.error('Error saving notes:', error);
      toast({
        title: "Error",
        description: "Failed to save notes",
        variant: "destructive"
      });
    } finally {
      setSavingNotes(false);
    }
  };

  // Delayed refetch to catch race conditions with system messages
  useEffect(() => {
    if (conversationId) {
      const timer = setTimeout(() => {
        console.log('[LiveChat] Delayed refetch for conversation:', conversationId);
        fetchMessages();
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [conversationId]);

  const handleInputChange = (value: string) => {
    setInput(value);
    
    // Broadcast typing status using broadcast channel
    if (presenceChannelRef.current && value.trim()) {
      presenceChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { agentTyping: true, agentViewing: true }
      });
      console.log('[LiveChat] Sent typing broadcast');
      
      // Clear typing after 3 seconds of inactivity
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      
      typingTimeoutRef.current = setTimeout(() => {
        if (presenceChannelRef.current) {
          presenceChannelRef.current.send({
            type: 'broadcast',
            event: 'typing',
            payload: { agentTyping: false, agentViewing: true }
          });
          console.log('[LiveChat] Sent typing stopped broadcast');
        }
      }, 3000);
    }
  };

  const handleSuggestReply = async () => {
    setSuggesting(true);
    setSuggestion(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");
      const { data, error } = await supabase.functions.invoke('agent-suggest-reply', {
        body: { conversationId },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) throw error;
      if (!data?.draft) throw new Error("No draft returned");
      setSuggestion({ draft: data.draft, sources: data.sources || [], crisis: !!data.crisis, agentNote: data.agentNote || "" });
      setDraftText(data.draft);
      setSourcesOpen(false);
    } catch (err) {
      console.error('[LiveChat] Suggest reply failed:', err);
      toast({ title: "Couldn't draft reply", description: getErrorMessage(err, "Try again in a moment."), variant: "destructive" });
    } finally {
      setSuggesting(false);
    }
  };

  const dismissSuggestion = () => {
    setSuggestion(null);
    setDraftText("");
    setSourcesOpen(false);
  };

  const insertSuggestionIntoComposer = () => {
    setInput(draftText);
    dismissSuggestion();
    inputRef.current?.focus();
  };

  const sendSuggestion = async () => {
    const text = draftText.trim();
    if (!text) return;
    await sendMessage(text);
    dismissSuggestion();
  };


  const sendMessage = async (override?: string) => {
    const messageText = (override ?? input).trim();
    if (!messageText) return;

    // Clear typing indicator
    if (presenceChannelRef.current) {
      presenceChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { agentTyping: false, agentViewing: true }
      });
    }
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    setLoading(true);
    if (override === undefined) setInput("");
    // Always pull the agent down to the latest when they send
    isAtBottomRef.current = true;
    requestAnimationFrame(() => scrollToBottom('smooth'));

    console.log('[LiveChat] Sending message via agent-send-message function');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      console.log('[LiveChat] Invoking agent-send-message for session:', sessionId);

      const { data, error } = await supabase.functions.invoke('agent-send-message', {
        body: { 
          sessionId,
          content: messageText 
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      console.log('[LiveChat] Raw response from agent-send-message:', { data, error });

      if (error) {
        console.error('[LiveChat] Error from agent-send-message:', error);
        throw error;
      }

      if (!data || Object.keys(data).length === 0) {
        console.warn('[LiveChat] Received empty response data:', data);
      } else {
        console.log('[LiveChat] Message sent successfully:', data);
        console.log('[LiveChat] Response contains:', {
          hasSuccess: 'success' in data,
          hasMessage: 'message' in data,
          hasConversationId: 'conversationId' in data
        });
      }

      // Refetch messages to ensure assistant message appears
      console.log('[LiveChat] Refetching messages after send...');
      setTimeout(() => {
        fetchMessages();
      }, 500);
    } catch (error) {
      console.error('[LiveChat] Failed to send message:', error);
      toast({
        title: "Error",
        description: "Failed to send message",
        variant: "destructive"
      });
      setInput(messageText);
    } finally {
      setLoading(false);
    }
  };

  const handleResolve = async () => {
    setResolving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      const response = await supabase.functions.invoke('resolve-support-session', {
        body: { sessionId },
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (response.error) throw response.error;

      toast({
        title: "Session Resolved",
        description: "The support session has been marked as resolved."
      });

      // Wait a moment for database to update before calling onResolve
      setTimeout(() => {
        onResolve();
      }, 500);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to resolve session",
        variant: "destructive"
      });
    } finally {
      setResolving(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const askAiAnalysis = async () => {
    if (!aiQuestion.trim()) return;

    setAnalyzingAi(true);
    const question = aiQuestion;
    setAiQuestion("");

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      const { data, error } = await supabase.functions.invoke('agent-ai-analysis', {
        body: { 
          conversationId,
          question 
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (error) throw error;

      setAiAnalysis(data.analysis);
    } catch (error) {
      console.error('[LiveChat] AI analysis error:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to get AI analysis"),
        variant: "destructive"
      });
      setAiQuestion(question);
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleAiKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      askAiAnalysis();
    }
  };

  // Get all attachments from messages
  const attachments = useMemo(() => {
    return messages
      .filter(msg => msg.attachment_url)
      .map(msg => ({
        id: msg.id,
        url: msg.attachment_url!,
        name: msg.attachment_name || 'Unknown file',
        type: msg.attachment_type || 'application/octet-stream',
        size: msg.attachment_size || 0,
        created_at: msg.created_at,
        role: msg.role
      }));
  }, [messages]);

  return (
    <div className="flex flex-col h-full">
      <div className="border-b p-3 md:p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h2 
            className="text-lg font-semibold cursor-pointer hover:text-primary transition-colors"
            onClick={onBack}
            title="Back to sessions"
          >
            Support Desk
          </h2>
          {assignedAgentName && sessionStatus === 'active' && (
            <Badge variant="outline" className="text-xs">
              <span className="mr-1">👤</span>
              {assignedAgentName}
            </Badge>
          )}
          {sessionStatus === 'resolved' && (
            <Badge variant="secondary" className="text-xs">
              Resolved
            </Badge>
          )}
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
      <ScrollArea ref={scrollAreaRef} className="h-full p-4">
        <div className="space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] md:max-w-[70%] rounded-lg px-3 md:px-4 py-2 ${
                  msg.role === 'user'
                    ? 'bg-primary text-primary-foreground'
                    : msg.is_human_agent
                    ? 'bg-accent text-accent-foreground border-2 border-primary'
                    : 'bg-muted'
                }`}
              >
                {msg.is_human_agent && (
                  <div className="text-xs font-semibold mb-1 flex items-center gap-1">
                    👤 {msg.agent_name || 'Support Agent'}
                  </div>
                )}
                {!msg.is_human_agent && msg.role === 'assistant' && (
                  <div className="text-xs font-semibold mb-1">
                    🤖 AI Assistant
                  </div>
                )}
                {msg.role === 'user' && (
                  <div className="text-xs font-semibold mb-1">
                    👤 Visitor
                  </div>
                )}
                {msg.attachment_url && (
                  <div className="mb-2">
                    {msg.attachment_type?.startsWith('image/') ? (
                      <a href={msg.attachment_url} target="_blank" rel="noopener noreferrer">
                        <img 
                          src={msg.attachment_url} 
                          alt={msg.attachment_name} 
                          loading="lazy"
                          className="max-w-full max-h-64 rounded cursor-pointer hover:opacity-90"
                        />
                      </a>
                    ) : (
                      <a 
                        href={msg.attachment_url} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 p-2 bg-background/10 rounded hover:bg-background/20 transition-colors"
                      >
                        <Paperclip className="h-4 w-4" />
                        <span className="text-sm truncate max-w-[200px]">{msg.attachment_name}</span>
                        <span className="text-xs opacity-70">
                          ({Math.round((msg.attachment_size || 0) / 1024)}KB)
                        </span>
                      </a>
                    )}
                  </div>
                )}
                <div className="text-sm prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown>{normalizeMessageContent(msg.content)}</ReactMarkdown>
                </div>
                <div className="text-xs opacity-70 mt-1">
                  {new Date(msg.created_at).toLocaleTimeString()}
                </div>
              </div>
            </div>
          ))}
          <div ref={scrollRef} />
        </div>
      </ScrollArea>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-xs font-medium shadow-lg hover:opacity-90 transition-opacity"
            aria-label={`Jump to ${unreadCount} new message${unreadCount === 1 ? '' : 's'}`}
          >
            <ChevronDown className="h-3.5 w-3.5" />
            {unreadCount} new message{unreadCount === 1 ? '' : 's'}
          </button>
        )}
      </div>

      <div className="border-t p-3 md:p-4 space-y-2">
        {/* Consolidated Agent Tools */}
        <Collapsible open={agentToolsOpen} onOpenChange={setAgentToolsOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="outline" size="sm" className="w-full mb-2 text-xs md:text-sm">
              <Wrench className="h-3 w-3 md:h-4 md:w-4 mr-2" />
              Agent Tools
              {agentToolsOpen ? <ChevronUp className="h-3 w-3 md:h-4 md:w-4 ml-auto" /> : <ChevronDown className="h-3 w-3 md:h-4 md:w-4 ml-auto" />}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="mb-2">
            <ScrollArea className="max-h-[50vh] md:max-h-[40vh]">
              <div className="space-y-2 p-3 bg-muted/30 rounded-lg border">
                {/* Reassign Section - Collapsible */}
                {availableAgents.length > 0 && (
                  <Collapsible open={reassignOpen} onOpenChange={setReassignOpen}>
                    <CollapsibleTrigger className="flex items-center justify-between w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                      <div className="flex items-center gap-2">
                        <UserPlus className="h-3 w-3" />
                        Reassign Session
                      </div>
                      {reassignOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </CollapsibleTrigger>
                    <CollapsibleContent className="pt-2 pb-2 border-b">
                      <div className="flex flex-wrap gap-2">
                        {availableAgents.map((agent) => (
                          <Button
                            key={agent.user_id}
                            variant="outline"
                            size="sm"
                            className="text-xs h-8"
                            disabled={reassigning}
                            onClick={() => reassignSession(agent.user_id)}
                          >
                            {agent.name}
                          </Button>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}

                {/* AI Analysis Section - Collapsible */}
                <Collapsible open={aiAnalysisOpen} onOpenChange={setAiAnalysisOpen}>
                  <CollapsibleTrigger className="flex items-center justify-between w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-3 w-3" />
                      AI Analysis
                    </div>
                    {aiAnalysisOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 pt-2">
                    <div className="flex gap-2">
                      <Input
                        value={aiQuestion}
                        onChange={(e) => setAiQuestion(e.target.value)}
                        onKeyPress={handleAiKeyPress}
                        placeholder="Ask AI about this conversation..."
                        disabled={analyzingAi}
                        className="text-sm"
                      />
                      <Button 
                        onClick={askAiAnalysis} 
                        disabled={analyzingAi || !aiQuestion.trim()}
                        size="sm"
                      >
                        <Sparkles className="h-4 w-4" />
                      </Button>
                    </div>
                    {aiAnalysis && (
                      <div className="bg-purple-500/10 border border-purple-500/20 rounded-lg p-3">
                        <div className="flex items-center justify-between mb-1">
                          <div className="text-xs font-semibold text-purple-600 dark:text-purple-400 flex items-center gap-1">
                            <Sparkles className="h-3 w-3" />
                            AI Analysis (Private)
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 px-2 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              setAiAnalysis(null);
                              setAiQuestion("");
                            }}
                          >
                            Clear
                          </Button>
                        </div>
                        <div className="max-h-[200px] overflow-y-auto">
                          <div className="text-sm prose prose-sm dark:prose-invert max-w-none pr-2">
                            <ReactMarkdown>{aiAnalysis}</ReactMarkdown>
                          </div>
                        </div>
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>

                {/* Session Notes Section - Collapsible */}
                <Collapsible open={sessionNotesOpen} onOpenChange={setSessionNotesOpen}>
                  <CollapsibleTrigger className="flex items-center justify-between w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                    <div className="flex items-center gap-2">
                      <FileText className="h-3 w-3" />
                      Session Notes
                    </div>
                    {sessionNotesOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 pt-2">
                    <Textarea
                      value={sessionNotes}
                      onChange={(e) => setSessionNotes(e.target.value)}
                      placeholder="Notes about this session..."
                      className="min-h-[80px] text-sm"
                    />
                    <Button 
                      onClick={saveSessionNotes} 
                      disabled={savingNotes}
                      size="sm"
                      variant="secondary"
                      className="w-full text-xs"
                    >
                      {savingNotes ? "Saving..." : "Save Notes"}
                    </Button>
                  </CollapsibleContent>
                </Collapsible>

                {/* Attachments Section - Collapsible */}
                <Collapsible open={attachmentsOpen} onOpenChange={setAttachmentsOpen}>
                  <CollapsibleTrigger className="flex items-center justify-between w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                    <div className="flex items-center gap-2">
                      <Paperclip className="h-3 w-3" />
                      Attachments ({attachments.length})
                    </div>
                    {attachmentsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-2">
                    {attachments.length === 0 ? (
                      <div className="text-xs text-muted-foreground text-center py-2">
                        No attachments in this conversation
                      </div>
                    ) : (
                      <ScrollArea className="max-h-[150px]">
                        <div className="space-y-2 pr-4">
                          {attachments.map((attachment) => (
                            <div 
                              key={attachment.id}
                              className="border rounded p-2 hover:bg-muted/50 transition-colors text-xs"
                            >
                              <div className="flex items-center gap-2">
                                {attachment.type.startsWith('image/') ? (
                                  <a 
                                    href={attachment.url} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="shrink-0"
                                  >
                                    <img 
                                      src={attachment.url} 
                                      alt={attachment.name}
                                      loading="lazy"
                                      className="w-10 h-10 object-cover rounded cursor-pointer hover:opacity-80"
                                    />
                                  </a>
                                ) : (
                                  <div className="w-10 h-10 flex items-center justify-center bg-muted rounded shrink-0">
                                    <Paperclip className="h-4 w-4 text-muted-foreground" />
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <a 
                                    href={attachment.url} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="font-medium hover:underline truncate block"
                                  >
                                    {attachment.name}
                                  </a>
                                  <div className="text-muted-foreground">
                                    {Math.round(attachment.size / 1024)} KB • {attachment.role === 'user' ? 'Visitor' : 'Support'}
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    )}
                  </CollapsibleContent>
                </Collapsible>

                {/* Assignment History Section - Collapsible */}
                <Collapsible open={historyOpen} onOpenChange={setHistoryOpen}>
                  <CollapsibleTrigger className="flex items-center justify-between w-full py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
                    <div className="flex items-center gap-2">
                      <History className="h-3 w-3" />
                      Assignment History ({assignmentHistory.length})
                    </div>
                    {historyOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-2">
                    {assignmentHistory.length === 0 ? (
                      <div className="text-xs text-muted-foreground text-center py-2">
                        No assignment history
                      </div>
                    ) : (
                      <ScrollArea className="max-h-[150px]">
                        <div className="space-y-2 pr-4">
                          {assignmentHistory.map((entry) => (
                            <div 
                              key={entry.id}
                              className="border rounded p-2 text-xs bg-background"
                            >
                              <div className="flex items-center justify-between mb-1">
                                <span className="font-medium capitalize">{entry.action}</span>
                                <span className="text-muted-foreground">
                                  {new Date(entry.created_at).toLocaleString()}
                                </span>
                              </div>
                              {entry.from_agent_name && entry.to_agent_name && (
                                <div className="flex items-center gap-1 text-muted-foreground">
                                  <span>{entry.from_agent_name}</span>
                                  <ArrowRight className="h-3 w-3" />
                                  <span>{entry.to_agent_name}</span>
                                </div>
                              )}
                              {!entry.from_agent_name && entry.to_agent_name && (
                                <div className="text-muted-foreground">
                                  Assigned to {entry.to_agent_name}
                                </div>
                              )}
                              {entry.assigned_by_name && (
                                <div className="text-muted-foreground mt-0.5">
                                  By: {entry.assigned_by_name}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              </div>
            </ScrollArea>
          </CollapsibleContent>
        </Collapsible>

        {relatedTickets.length > 0 && (
          <Collapsible open={relatedTicketsOpen} onOpenChange={setRelatedTicketsOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="w-full mb-2 text-xs md:text-sm">
                <Ticket className="h-3 w-3 md:h-4 md:w-4 mr-2" />
                Related Tickets ({relatedTickets.length})
                {relatedTicketsOpen ? <ChevronUp className="h-3 w-3 md:h-4 md:w-4 ml-auto" /> : <ChevronDown className="h-3 w-3 md:h-4 md:w-4 ml-auto" />}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 mb-2">
              {relatedTickets.map((ticket) => (
                <div 
                  key={ticket.id}
                  onClick={() => onTicketSelect?.(ticket.id)}
                  className="text-xs p-2 bg-background rounded border hover:border-primary/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono font-medium">{ticket.ticket_number}</span>
                    <Badge variant={ticket.status === 'resolved' ? 'secondary' : 'default'} className="text-[10px]">
                      {ticket.status}
                    </Badge>
                  </div>
                  <div className="font-medium mb-1">{ticket.subject}</div>
                  <div className="text-muted-foreground">{new Date(ticket.created_at).toLocaleDateString()}</div>
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}

        {otherChats.length > 0 && (
          <Collapsible open={otherChatsOpen} onOpenChange={setOtherChatsOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="w-full mb-2 text-xs md:text-sm">
                <MessageSquare className="h-3 w-3 md:h-4 md:w-4 mr-2" />
                Other Chats with this User ({otherChats.length})
                {otherChatsOpen ? <ChevronUp className="h-3 w-3 md:h-4 md:w-4 ml-auto" /> : <ChevronDown className="h-3 w-3 md:h-4 md:w-4 ml-auto" />}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 mb-2">
              <ScrollArea className="max-h-[200px]">
                <div className="space-y-2 pr-4">
                  {otherChats.map((chat) => {
                    const isCurrentChat = chat.conversation_id === conversationId;
                    return (
                      <div 
                        key={chat.id}
                        onClick={() => !isCurrentChat && onConversationSelect?.(chat.conversation_id)}
                        className={`text-xs p-2 rounded border transition-colors ${
                          isCurrentChat 
                            ? 'bg-primary/10 border-primary ring-2 ring-primary/20 cursor-default' 
                            : 'bg-background hover:border-primary/50 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-1.5">
                            {chat.assigned_to === 'AI Assistant' ? (
                              <Bot className="h-3 w-3 text-muted-foreground" />
                            ) : (
                              <User className="h-3 w-3 text-primary" />
                            )}
                            <span className="font-medium">{chat.assigned_to}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            {isCurrentChat && (
                              <Badge variant="default" className="text-[10px] bg-primary">
                                Current
                              </Badge>
                            )}
                            <Badge 
                              variant={chat.status === 'resolved' ? 'secondary' : chat.status === 'active' ? 'default' : 'outline'} 
                              className="text-[10px]"
                            >
                              {chat.status === 'ai' ? 'AI Only' : chat.status}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span>{new Date(chat.created_at).toLocaleDateString()}</span>
                          <span>{chat.message_count} messages</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </CollapsibleContent>
          </Collapsible>
        )}

        {suggestion && (
          <div className={`rounded-lg border p-3 space-y-2 ${suggestion.crisis ? 'border-destructive/60 bg-destructive/5' : 'border-primary/30 bg-primary/5'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium">
                <Wand2 className="h-3.5 w-3.5" />
                Suggested reply
              </div>
              <Button variant="ghost" size="icon" className="h-6 w-6 -mr-1 -mt-1" onClick={dismissSuggestion} aria-label="Dismiss suggestion">
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            {suggestion.crisis && (
              <div className="flex items-start gap-2 text-xs text-destructive bg-destructive/10 rounded p-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>Crisis signals detected. Follow your crisis protocol and verify emergency resources before sending.</span>
              </div>
            )}
            {suggestion.agentNote && (
              <div className="flex items-start gap-2 text-xs rounded p-2 border border-yellow-500/60 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400">
                <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <div className="space-y-0.5">
                  <div className="font-medium">Note to agent (not sent to visitor)</div>
                  <div className="whitespace-pre-wrap">{suggestion.agentNote}</div>
                </div>
              </div>
            )}
            <Textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={5}
              className="text-sm"
              placeholder="Draft will appear here..."
            />
            <p className="text-[11px] text-muted-foreground">Drafted from your knowledge base. Review and edit before sending.</p>
            {suggestion.sources.length > 0 && (
              <Collapsible open={sourcesOpen} onOpenChange={setSourcesOpen}>
                <CollapsibleTrigger className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                  {sourcesOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  Sources ({suggestion.sources.length})
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-1">
                  <ul className="text-xs space-y-1">
                    {suggestion.sources.map((s, i) => (
                      <li key={i} className="truncate">
                        {s.url ? (
                          <a href={s.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{s.title}</a>
                        ) : (
                          <span>{s.title}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <Button size="sm" onClick={sendSuggestion} disabled={loading || !draftText.trim()} className="w-full sm:w-auto">
                <Send className="h-3 w-3 mr-2" /> Use & send
              </Button>
              <Button size="sm" variant="outline" onClick={insertSuggestionIntoComposer} disabled={!draftText.trim()} className="w-full sm:w-auto">
                Insert into composer
              </Button>
            </div>
          </div>
        )}

        <div className="flex gap-2 flex-col sm:flex-row sm:items-end">
          <Textarea
            ref={inputRef}
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyPress}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            placeholder="Type your message... (Shift+Enter for new line)"
            disabled={loading}
            rows={2}
            className="text-sm resize-none max-h-40 overflow-y-auto min-h-[40px]"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSuggestReply}
            disabled={suggesting || loading}
            className="w-full sm:w-auto"
            title="Draft a reply from your knowledge base"
          >
            {suggesting ? <Loader2 className="h-3 w-3 md:h-4 md:w-4 animate-spin mr-0 sm:mr-2" /> : <Wand2 className="h-3 w-3 md:h-4 md:w-4 mr-0 sm:mr-2" />}
            <span className="hidden sm:inline">Suggest</span>
          </Button>
          <Button onClick={() => sendMessage()} disabled={loading || !input.trim()} size="sm" className="w-full sm:w-auto">
            <Send className="h-3 w-3 md:h-4 md:w-4 mr-0 sm:mr-2" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>

        <Button 
          onClick={handleResolve} 
          disabled={resolving}
          variant="destructive"
          size="sm"
          className="w-full text-xs md:text-sm"
        >
          <Check className="h-3 w-3 md:h-4 md:w-4 mr-2" />
          {resolving ? "Resolving..." : "Resolve Session"}
        </Button>
      </div>
    </div>
  );
};
