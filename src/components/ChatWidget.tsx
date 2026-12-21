// ChatWidget - Main chat interface component
import { decideStreamRecovery } from "@/lib/streamRecovery";
import { getErrorMessage } from "@/lib/errors";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { MessageCircle, X, Send, SendHorizontal, Mail, Eye, Maximize2, Minimize2, Paperclip, ArrowRight, XCircle, Check, Move, Ticket, User, ArrowLeft, Plus, Inbox, Mic, MicOff, ChevronDown, MoreHorizontal, SquarePen, Clock, Download } from "lucide-react";
import Draggable, { type DraggableData, type DraggableEvent } from "react-draggable";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { initSupabase, getSupabaseClient, getSupabaseUrl, invokeWithSession, invokeStreamingWithSession } from "@/utils/widgetSupabaseClient";
import { uploadAttachment, MAX_ATTACHMENT_BYTES, type UploadedAttachment } from "@/utils/attachmentUpload";
import { getVisitorSessionId, getSignedToken, initializeSession } from "@/utils/visitorSession";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { playNotificationSound } from "@/utils/notificationSound";
import { storeTickets } from "@/utils/ticketStorage";
import { normalizeMessageContent } from "@/utils/messageNormalizer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { useIsMobile } from "@/hooks/use-mobile";
import { SupportTicketsList } from "@/components/SupportTicketsList";
import { SimpleTypingIndicator } from "@/components/SimpleTypingIndicator";
import { WidgetChatInbox, Conversation } from "@/components/widget/WidgetChatInbox";
import { WidgetQuickHelp } from "@/components/widget/WidgetQuickHelp";

interface Message {
  id?: string;
  role: "user" | "assistant" | "system";
  content: string;
  is_human_agent?: boolean;
  agent_user_id?: string | null;
  agent_name?: string | null;
  agent_avatar_url?: string | null;
  created_at?: string;
  read_by_agent?: boolean;
  read_at?: string | null;
  attachment_url?: string;
  attachment_name?: string;
  attachment_type?: string;
  attachment_size?: number;
  /** Inline "reply failed" bubble with a retry action (never persisted). */
  failedTurn?: { text: string; clientMessageId: string };
}

/** A persisted message as returned by widget-get-messages and the widget WebSocket. */
interface ServerMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  is_human_agent?: boolean | null;
  agent_user_id?: string | null;
  agent_name?: string | null;
  agent_avatar_url?: string | null;
  created_at: string;
  read_by_agent?: boolean | null;
  read_at?: string | null;
}

/** Events pushed by the widget WebSocket. */
interface WidgetSocketEvent {
  type: string;
  messages?: ServerMessage[];
  message?: ServerMessage;
  session?: { status?: string };
  messageId?: string;
  read_at?: string | null;
}

/** Minimal Web Speech API surface used for voice input (not in the DOM typings). */
interface SpeechRecognitionResultEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  start(): void;
  stop(): void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

const FAILED_TURN_STRINGS: Record<string, { msg: string; retry: string }> = {
  nl: { msg: "Er ging iets mis bij het beantwoorden van je bericht.", retry: "Opnieuw proberen" },
  en: { msg: "Something went wrong while answering your message.", retry: "Try again" },
  de: { msg: "Beim Beantworten deiner Nachricht ist etwas schiefgelaufen.", retry: "Erneut versuchen" },
  fr: { msg: "Une erreur s'est produite lors de la réponse à votre message.", retry: "Réessayer" },
};
const SUPPORT_MESSAGE_STRINGS: Record<string, { label: string; prompt: string }> = {
  nl: { label: "Bericht aan support sturen", prompt: "Ik wil graag een bericht naar het supportteam sturen." },
  en: { label: "Send a message to support", prompt: "I would like to send a message to the support team." },
  de: { label: "Nachricht an den Support senden", prompt: "Ich möchte eine Nachricht an das Support-Team senden." },
  fr: { label: "Envoyer un message au support", prompt: "Je souhaite envoyer un message à l'équipe support." },
};
const newClientMessageId = (): string => {
  try { if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID(); } catch { /* ignore */ }
  return `cm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

// atlas-dark palette (Interactivated site tokens). Only read when
// widgetVariant === 'atlas-dark'; all other variants keep their own values.
const ATLAS_DM = {
  bg: 'oklch(15.5% 0.02 262)',
  headerBg: 'oklch(20.8% 0.042 265.755)',
  msgBg: 'oklch(20.8% 0.042 265.755)',
  inputBg: 'oklch(18% 0.04 260)',
  inputBorder: 'oklch(32% 0.04 262)',
  text: 'oklch(97% 0.006 250)',
  textMuted: 'oklch(78% 0.03 255)',
  border: 'oklch(32% 0.04 262)',
};

export interface QuickHelpTileConfig {
  id: string;
  label: string;
  prompt: string;
  enabled: boolean;
  order: number;
}

export interface ChatWidgetProps {
  supabaseUrl?: string;
  supabaseKey?: string;
  widgetId?: string;
  primaryColor?: string;
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
  launcherPosition?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "side-tab-right-center" | "bottom-right-above-cart" | "right-edge-peek";
  greeting?: string;
  autoOpen?: boolean;
  openDelay?: number;
  widgetTitle?: string;
  welcomeMessage?: string;
  supportOnline?: boolean;
  supportHours?: string;
  quickHelpTiles?: QuickHelpTileConfig[];
  widgetVariant?: "bubble" | "pill" | "text-bar" | "dark-minimal" | "atlas-dark";
  widgetFont?: string | null;
  ownerPlanFeatures?: {
    can_contact_human: boolean;
    has_advanced_support: boolean;
    plan_type: string;
  };
  ticketsEnabled?: boolean;
  multiChatEnabled?: boolean;
  launcherEmoji?: string;
  defaultLanguage?: string;
  uiStrings?: {
    inputPlaceholder?: string;
    inputUploading?: string;
    inputListening?: string;
  };
  widgetVersion?: string;
  /** false → no human handoff UI (talk-to-human tiles hidden, support-message action shown). */
  humanHandoffEnabled?: boolean;
  /** true → hide every ZeroHassle mention / link in the widget. */
  whiteLabel?: boolean;
  brandName?: string;
  privacyUrl?: string | null;
  /** Tenant terms URL; shown next to the privacy link where one is rendered (only when set). */
  termsUrl?: string | null;
}

export const ChatWidget = ({
  supabaseUrl,
  supabaseKey,
  widgetId: widgetIdProp,
  primaryColor = "#F58220",
  position = "bottom-right",
  launcherPosition,
  greeting,
  autoOpen = false,
  openDelay = 0,
  widgetTitle,
  welcomeMessage,
  supportOnline = true,
  supportHours,
  quickHelpTiles,
  widgetVariant = "bubble",
  widgetFont,
  ownerPlanFeatures,
  ticketsEnabled = true,
  multiChatEnabled = true,
  launcherEmoji,
  uiStrings,
  widgetVersion,
  defaultLanguage,
  humanHandoffEnabled = true,
  whiteLabel = false,
  brandName,
}: ChatWidgetProps = {}) => {
  const widgetLang = String(defaultLanguage || (typeof navigator !== "undefined" ? navigator.language : "en") || "en").slice(0, 2).toLowerCase();
  const failedStrings = FAILED_TURN_STRINGS[widgetLang] || FAILED_TURN_STRINGS.en;
  const supportMsgStrings = SUPPORT_MESSAGE_STRINGS[widgetLang] || SUPPORT_MESSAGE_STRINGS.en;
  // atlas-dark reuses the dark-minimal layout/logic; its look comes from a
  // scoped stylesheet injected only for that variant (see widget/atlasDarkTheme).
  const isAtlas = widgetVariant === 'atlas-dark';
  const isDarkMinimal = widgetVariant === 'dark-minimal' || isAtlas;
  const zh = (hook: string) => (isAtlas ? hook : undefined);
  // Dark-minimal theme colors
  const dm = isAtlas ? ATLAS_DM : {
    bg: '#0d0f1a',
    headerBg: '#131528',
    msgBg: 'rgba(30, 33, 60, 0.85)',
    inputBg: '#131528',
    inputBorder: '#2a2d5a',
    text: '#e8eaf2',
    textMuted: '#9ba0bf',
    border: 'rgba(255,255,255,0.06)',
  };
  const [isOpen, setIsOpen] = useState(false);
  // atlas-dark only: animate the panel out before unmounting. Other variants
  // close instantly exactly as before (closePanel === setIsOpen(false)).
  const [isClosing, setIsClosing] = useState(false);
  const closePanel = useCallback(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (isAtlas && !reduce) {
      setIsClosing(true);
      window.setTimeout(() => { setIsClosing(false); setIsOpen(false); }, 200);
      return;
    }
    setIsOpen(false);
  }, [isAtlas]);
  const atlasWasOpenRef = useRef(false);
  useEffect(() => {
    if (!isAtlas) return;
    if (isOpen) { atlasWasOpenRef.current = true; return; }
    if (!atlasWasOpenRef.current) return;
    // Return focus to the launcher after the panel closes.
    const raf = requestAnimationFrame(() => {
      const btn = document.querySelector<HTMLButtonElement>('#zerohassle-chat-widget [data-zh="launcher"] button');
      btn?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [isAtlas, isOpen]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [shouldShowAiThinking, setShouldShowAiThinking] = useState(false);
  const [isSearchingKnowledge, setIsSearchingKnowledge] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [humanRequested, setHumanRequested] = useState(false);
  const [humanSupportDialogOpen, setHumanSupportDialogOpen] = useState(false);
  const [supportEmail, setSupportEmail] = useState("");
  const [agentJoined, setAgentJoined] = useState(false);
  const [supportSessionResolved, setSupportSessionResolved] = useState(false);
  const [supportSessionReopened, setSupportSessionReopened] = useState(false);
  const [isAgentTyping, setIsAgentTyping] = useState(false);
  const [isAgentViewing, setIsAgentViewing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() => typeof window !== "undefined" && window.innerWidth < 768);
  const { toast } = useToast();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const lastAgentPresenceAtRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [lastSeenMessageCount, setLastSeenMessageCount] = useState(0);
  const [isUserScrolling, setIsUserScrolling] = useState(false);
  // Use a ref instead of state so focus/blur don't trigger a full re-render (which caused content jumping)
  const isInputFocusedRef = useRef(false);
  const userScrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Map<string, { name: string; progress: number; size: number }>>(new Map());
  const [unreadAgentMessages, setUnreadAgentMessages] = useState(0);
  const [activeTab, setActiveTab] = useState<"chat" | "tickets">("chat");
  const [widgetId, setWidgetId] = useState<string | null>(widgetIdProp || null);
  const [openTicketCount, setOpenTicketCount] = useState(0);
  const [hasKnowledgeBase, setHasKnowledgeBase] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  
  // Multi-conversation inbox state
  const [chatView, setChatView] = useState<"inbox" | "conversation">("conversation");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [visitorSessionId] = useState(() => getVisitorSessionId());

  // Voice-to-text state
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speechSupported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  // Track failed image URLs to stop retrying after 2 failures (prevents layout instability)
  const failedImageAttemptsRef = useRef<Map<string, number>>(new Map());
  const failedImagesRef = useRef<Set<string>>(new Set());

  const toggleListening = useCallback(() => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const speechWindow = window as SpeechWindow;
    const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';

    let finalTranscript = '';

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
        } else {
          interim = transcript;
        }
      }
      // Show interim results in the input
      setInput(prev => {
        const base = finalTranscript || prev;
        return interim ? `${base}${interim}` : base;
      });
    };

    recognition.onend = () => {
      setIsListening(false);
      if (finalTranscript) {
        setInput(finalTranscript);
      }
    };

    recognition.onerror = (event) => {
      console.error('[ChatWidget] Speech recognition error:', event.error);
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, [isListening]);

  const getBubbleStorageKey = () => {
    if (typeof window === "undefined") return null;
    try {
      // v2: discard stale (mid-screen) positions saved before corner re-validation
      return `zh_chatWidgetPosition_v2_${window.location.hostname}_${position}`;
    } catch {
      return null;
    }
  };

  // Constants for bubble size and safe margins
  const BUBBLE_SIZE = 56; // ~3.5rem (h-14 w-14)
  const SAFE_MARGIN = 8;  // Minimum distance from screen edge

  // Calculate bounds for the draggable bubble to keep it within viewport
  const getBubbleBounds = () => {
    if (typeof window === "undefined") {
      return { left: 0, top: 0, right: 0, bottom: 0 };
    }
    return {
      left: SAFE_MARGIN,
      top: SAFE_MARGIN,
      right: window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN,
      bottom: window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN,
    };
  };

  // Clamp a position to stay within viewport bounds
  const clampPosition = (pos: { x: number; y: number }) => {
    if (typeof window === "undefined") {
      return pos;
    }
    const bounds = getBubbleBounds();
    return {
      x: Math.max(bounds.left, Math.min(pos.x, bounds.right)),
      y: Math.max(bounds.top, Math.min(pos.y, bounds.bottom)),
    };
  };

  const getDefaultBubblePosition = () => {
    if (typeof window === "undefined") {
      return { x: 0, y: 0 };
    }

    const margin = 24; // ~1.5rem
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    switch (position) {
      case "top-left":
        return { x: margin, y: margin };
      case "top-right":
        return { x: vw - BUBBLE_SIZE - margin, y: margin };
      case "bottom-left":
        return { x: margin, y: vh - BUBBLE_SIZE - margin };
      case "bottom-right":
      default:
        return { x: vw - BUBBLE_SIZE - margin, y: vh - BUBBLE_SIZE - margin };
    }
  };

  const [bubblePosition, setBubblePosition] = useState(() => {
    if (typeof window === "undefined") {
      return { x: 0, y: 0 };
    }

    const fallback = getDefaultBubblePosition();

    try {
      const storageKey = getBubbleStorageKey();
      if (storageKey) {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
            const clamped = clampPosition(parsed);
            // Sanity check: must be near (within BUBBLE_SIZE * 1.5) of an actual edge.
            // Otherwise treat as stale (e.g., saved at a different viewport size).
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const tol = BUBBLE_SIZE * 1.5;
            const nearLeft = clamped.x < tol;
            const nearRight = clamped.x > vw - BUBBLE_SIZE - tol;
            const nearTop = clamped.y < tol;
            const nearBottom = clamped.y > vh - BUBBLE_SIZE - tol;
            if ((nearLeft || nearRight) && (nearTop || nearBottom)) {
              return clamped;
            }
          }
        }
      }
    } catch (error) {
      console.debug("[ChatWidget] Failed to read saved bubble position", error);
    }

    return fallback;
  });

  const isMobile = useIsMobile();

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // Re-clamp bubble position when window resizes
  useEffect(() => {
    if (isMobile) return; // Mobile uses fixed position, not draggable

    const handleResize = () => {
      setBubblePosition(prev => {
        const clamped = clampPosition(prev);
        // Only update if position actually changed
        if (clamped.x !== prev.x || clamped.y !== prev.y) {
          // Also update localStorage
          try {
            const storageKey = getBubbleStorageKey();
            if (storageKey) {
              localStorage.setItem(storageKey, JSON.stringify(clamped));
            }
          } catch (error) {
            console.debug("[ChatWidget] Failed to persist bubble position on resize", error);
          }
          return clamped;
        }
        return prev;
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMobile]);

  // Use owner's plan features from widget config, not visitor's auth status
  const effectivePlanFeatures = ownerPlanFeatures || {
    can_contact_human: false,
    has_advanced_support: false,
    plan_type: "free",
  };

  // Detect click outside on mobile to close widget
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Only on mobile (screen width < 768px)
      if (window.innerWidth >= 768) return;
      
      if (isOpen && widgetRef.current && !widgetRef.current.contains(event.target as Node)) {
        closePanel();
        setIsFullscreen(isMobile);
      }
    };

    if (isOpen) {
      // Add small delay to prevent immediate close when opening
      setTimeout(() => {
        document.addEventListener('mousedown', handleClickOutside);
      }, 100);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Use refs to track mutable state without causing re-renders / re-attaching the scroll listener
  const isNearBottomRef = useRef(true);
  const hasNewMessagesRef = useRef(false);
  const messagesLengthRef = useRef(0);

  // Keep refs in sync with state
  useEffect(() => { isNearBottomRef.current = isNearBottom; }, [isNearBottom]);
  useEffect(() => { hasNewMessagesRef.current = hasNewMessages; }, [hasNewMessages]);
  useEffect(() => { messagesLengthRef.current = messages.length; }, [messages.length]);

  // Track scroll position - attach ONCE when widget opens, never re-attach on message updates
  useEffect(() => {
    if (!isOpen) return;

    // Poll for viewport since ScrollArea renders async
    let viewport: Element | null = null;
    const attach = () => {
      viewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]') ?? null;
      if (!viewport) return false;

      const handleScroll = () => {
        if (!viewport) return;
        const { scrollTop, scrollHeight, clientHeight } = viewport as HTMLElement;
        const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
        const nearBottom = distanceFromBottom < 100;

        if (nearBottom !== isNearBottomRef.current) {
          setIsNearBottom(nearBottom);
        }
        setShowScrollButton(!nearBottom && messagesLengthRef.current > 0);

        if (nearBottom && hasNewMessagesRef.current) {
          setHasNewMessages(false);
          setLastSeenMessageCount(messagesLengthRef.current);
        }

        if (!nearBottom) {
          setIsUserScrolling(true);
          if (userScrollTimeoutRef.current) clearTimeout(userScrollTimeoutRef.current);
          userScrollTimeoutRef.current = setTimeout(() => setIsUserScrolling(false), 1500);
        } else {
          setIsUserScrolling(false);
          if (userScrollTimeoutRef.current) clearTimeout(userScrollTimeoutRef.current);
        }
      };

      viewport.addEventListener('scroll', handleScroll, { passive: true });
      return () => {
        viewport?.removeEventListener('scroll', handleScroll);
        if (userScrollTimeoutRef.current) clearTimeout(userScrollTimeoutRef.current);
      };
    };

    // Try immediately, then after short delay if ScrollArea hasn't rendered yet
    const cleanup = attach();
    if (cleanup) return cleanup;
    const timer = setTimeout(() => attach(), 100);
    return () => clearTimeout(timer);
  }, [isOpen]); // ← Only depends on isOpen, NOT messages.length

  // Detect new messages and show indicator
  useEffect(() => {
    if (messages.length > lastSeenMessageCount && !isNearBottom) {
      setHasNewMessages(true);
    }
  }, [messages.length, lastSeenMessageCount, isNearBottom]);

  // Scroll to bottom helper function
  const scrollToBottom = () => {
    const viewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]');
    if (viewport) {
      requestAnimationFrame(() => {
        viewport.scrollTop = viewport.scrollHeight;
      });
    }
  };

  // Force scroll to bottom and focus input when chat opens
  useEffect(() => {
    if (isOpen && activeTab === "chat") {
      // Single deferred scroll after layout settles — avoids layout-thrashing chains
      const timer = setTimeout(() => {
        scrollToBottom();
        textInputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [isOpen, activeTab]);

  // Auto-scroll to bottom when new messages arrive
  // - Always scroll if user is near bottom AND not currently typing
  // - Also scroll when AI is loading/responding, unless user is actively scrolling away
  // - NEVER scroll while input is focused (user is typing) — prevents content jumping
  useEffect(() => {
    if (messages.length > 0 && !isInputFocusedRef.current) {
      const shouldAutoScroll = isNearBottom || (isLoading && !isUserScrolling);
      if (shouldAutoScroll) {
        scrollToBottom();
        const timer = setTimeout(scrollToBottom, 100);
        return () => clearTimeout(timer);
      }
    }
  }, [messages.length, isNearBottom, isLoading, isUserScrolling]);

  // Also scroll when loading state changes to true (AI starts responding)
  // But not while user is actively typing in the input
  useEffect(() => {
    if (isLoading && !isUserScrolling && !isInputFocusedRef.current) {
      scrollToBottom();
      const timer = setTimeout(scrollToBottom, 100);
      return () => clearTimeout(timer);
    }
  }, [isLoading, isUserScrolling]);

  // Initialize Supabase client and restore conversation on mount
  useEffect(() => {
    initSupabase(supabaseUrl, supabaseKey);

    // Restore conversationId from localStorage and validate it
    const validateAndRestoreConversation = async () => {
      if (typeof window === "undefined") return;
      
      const storageKey = `zh_conv_${window.location.hostname}`;
      const savedConvId = localStorage.getItem(storageKey);
      
      if (!savedConvId) return;
      
      console.log("[ChatWidget] Attempting to restore conversation from localStorage:", savedConvId);
      
      // Validate the conversation by trying to fetch its messages
      // This will fail if the session doesn't own the conversation
      try {
        const { data, error } = await invokeWithSession('widget-get-messages', {
          body: { conversationId: savedConvId }
        });
        
        if (error || !data) {
          console.log("[ChatWidget] Failed to validate saved conversation, clearing localStorage:", error);
          localStorage.removeItem(storageKey);
          return;
        }
        
        // Conversation is valid - restore it
        console.log("[ChatWidget] Restored valid conversation:", savedConvId);
        setConversationId(savedConvId);
      } catch (err) {
        console.error("[ChatWidget] Error validating saved conversation:", err);
        localStorage.removeItem(storageKey);
      }
    };
    
    validateAndRestoreConversation();
  }, [supabaseUrl, supabaseKey]);

  // Fetch conversation history
  const fetchConversationHistory = async (convId: string, silent = false) => {
    const client = getSupabaseClient();
    if (!client) return;

    console.log("[ChatWidget] Fetching conversation history for:", convId);

    try {
      // Call backend function with session headers for authorization
      const { data: response, error } = await invokeWithSession('widget-get-messages', {
        body: { conversationId: convId }
      });

      if (error) {
        console.error("[ChatWidget] Error fetching history:", error);
        return;
      }

      const data: ServerMessage[] = response?.messages || [];
      const meta = response?.meta || {};

      // Load human requested state from server
      if (meta.humanRequested) {
        setHumanRequested(true);
      }

      // Store widgetId from conversation metadata
      if (meta.widgetId) {
        setWidgetId(meta.widgetId);
      }

      // Track if widget has knowledge base for indicator display
      if (meta.hasKnowledgeBase) {
        setHasKnowledgeBase(true);
      }

      // Initialize session resolved state from server
      if (meta.sessionResolved !== undefined) {
        setSupportSessionResolved(meta.sessionResolved);
        console.log("[ChatWidget] Session resolved state from server:", meta.sessionResolved);
      }
      
      // Initialize session reopened state from server
      if (meta.sessionReopened !== undefined) {
        setSupportSessionReopened(meta.sessionReopened);
        console.log("[ChatWidget] Session reopened state from server:", meta.sessionReopened);
      }

      if (data && data.length > 0) {
        console.log("[ChatWidget] Fetched", data.length, "historical messages");

        // Convert DB rows to UI message format with IDs for deduplication
        const historicalMessages = data.map((msg) => ({
          id: msg.id,
          role: msg.role as "user" | "assistant",
          content: msg.content,
          is_human_agent: msg.is_human_agent || false,
          agent_name: msg.agent_name || null,
          agent_avatar_url: msg.agent_avatar_url || null,
          created_at: msg.created_at,
        }));

        // Merge with existing messages, dedupe by ID and replace UI-only duplicates
        setMessages((prev) => {
          const idMap = new Map<string, Message>();

          // Add historical messages first (have IDs)
          for (const msg of historicalMessages) {
            idMap.set(msg.id, msg);
          }

          // Build a quick lookup of content already persisted
          const existingContent = new Set(
            historicalMessages.map((m) => `${m.role}:${m.content}`)
          );

          // Add UI-only messages that don't have IDs yet, but skip if same role+content exists in history
          for (const msg of prev) {
            const msgWithId = msg;
            if (!msgWithId.id) {
              const key = `${msg.role}:${msg.content}`;
              if (existingContent.has(key)) {
                continue; // skip UI-only duplicate of a persisted message
              }
              const tempId = `temp-${msg.role}-${msg.content.substring(0, 20)}`;
              if (!idMap.has(tempId)) {
                idMap.set(tempId, msg);
              }
            }
          }

          // Sort by created_at timestamp to ensure proper order
          const sortedMessages = Array.from(idMap.values()).sort((a, b) => {
            const timeA = a.created_at ? new Date(a.created_at).getTime() : Date.now();
            const timeB = b.created_at ? new Date(b.created_at).getTime() : Date.now();
            return timeA - timeB;
          });

          return sortedMessages;
        });

        // Chat history loaded silently - no toast needed
      }
    } catch (err) {
      console.error("[ChatWidget] Exception fetching history:", err);
    }
  };

  // Fetch conversation history when conversationId changes (backup for WebSocket)
  useEffect(() => {
    if (!conversationId) return;
    fetchConversationHistory(conversationId);
  }, [conversationId]);

  // Auto-refresh messages every 10 seconds (silent) - ensures mobile devices get updates
  useEffect(() => {
    if (!conversationId) return;

    const interval = setInterval(() => {
      console.log("[ChatWidget] Auto-refreshing messages...");
      fetchConversationHistory(conversationId, true); // silent = true
    }, 10000); // 10 seconds for reliable mobile updates

    return () => clearInterval(interval);
  }, [conversationId]);

  // Refetch when agent joins
  useEffect(() => {
    if (agentJoined && conversationId) {
      fetchConversationHistory(conversationId);
    }
  }, [agentJoined, conversationId]);

  // WebSocket connection for real-time updates
  useEffect(() => {
    if (!conversationId) return;

    console.log("[ChatWidget] Setting up WebSocket connection for conversation:", conversationId);

    // Connect to WebSocket edge function
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const baseUrl = supabaseUrl || import.meta.env.VITE_SUPABASE_URL;
    const wsUrl = baseUrl.replace('https://', `${protocol}//`).replace('http://', `${protocol}//`);
    const ws = new WebSocket(`${wsUrl}/functions/v1/widget-websocket`);

    ws.onopen = () => {
      console.log("[ChatWidget] WebSocket connected");
      // Subscribe to conversation updates
      // The signed visitor session travels in the message: browsers cannot set
      // headers on WebSocket connections.
      ws.send(JSON.stringify({
        type: "subscribe",
        conversationId,
        sessionToken: getSignedToken() ?? undefined,
      }));
    };

    ws.onmessage = (event) => {
      try {
        const data: WidgetSocketEvent = JSON.parse(event.data);
        console.log("[ChatWidget] WebSocket message:", data);

        if (data.type === "initial_messages" && data.messages) {
          // Handle initial message load
          const historicalMessages = data.messages.map((msg) => ({
            id: msg.id,
            role: msg.role as "user" | "assistant",
            content: msg.content,
            is_human_agent: msg.is_human_agent || false,
            agent_user_id: msg.agent_user_id,
            created_at: msg.created_at,
            read_by_agent: msg.read_by_agent || false,
            read_at: msg.read_at
          }));

          setMessages((prev) => {
            // Build map of all historical messages by ID
            const idMap = new Map<string, Message>();
            
            // Add historical messages from WebSocket
            for (const msg of historicalMessages) {
              idMap.set(msg.id, msg);
            }
            
            // Add any UI-only messages that don't have persisted equivalents yet
            for (const msg of prev) {
              if (!msg.id) {
                // This is a UI-only message, keep it unless we have a persisted version
                const hasPersisted = historicalMessages.some(
                  (hm) => hm.role === msg.role && hm.content === msg.content
                );
                if (!hasPersisted) {
                  const tempId = `temp-${Date.now()}-${Math.random()}`;
                  idMap.set(tempId, msg);
                }
              }
            }
            
            // Sort by created_at to ensure proper message order
            const sortedMessages = Array.from(idMap.values()).sort((a, b) => {
              const timeA = a.created_at ? new Date(a.created_at).getTime() : Date.now();
              const timeB = b.created_at ? new Date(b.created_at).getTime() : Date.now();
              return timeA - timeB;
            });
            
            return sortedMessages;
          });
        } else if (data.type === "new_message" && data.message) {
          // Handle new message from realtime
          const msg = data.message;
          console.log("[ChatWidget] ✅ Received new_message from WebSocket:", JSON.stringify(msg));
          
          // Increment unread count if message is from agent and widget is closed
          if (!isOpen && msg.is_human_agent) {
            setUnreadAgentMessages(prev => prev + 1);
          }
          
          // Play sound notification when agent sends a message
          if (msg.is_human_agent) {
            playNotificationSound();
          }
          
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.id).filter(Boolean));
            if (msg.id && existingIds.has(msg.id)) {
              return prev;
            }
            
            // Replace any matching UI-only temp message with persisted one.
            // For assistant messages, also replace any currently-streaming placeholder
            // (no id) to avoid duplicates when WebSocket delivers the persisted AI response.
            const filtered = prev.filter(
              (m) => {
                if (m.id) return true; // Keep all persisted messages
                // Remove temp messages matching role+content exactly
                if (m.role === msg.role && m.content === msg.content) return false;
                // Remove streaming assistant placeholder when the persisted AI message arrives
                if (msg.role === 'assistant' && m.role === 'assistant' && !m.id && !m.is_human_agent && !msg.is_human_agent) return false;
                return true;
              }
            );

            const newMessages = [
              ...filtered,
              {
                id: msg.id,
                role: msg.role,
                content: msg.content,
                is_human_agent: msg.is_human_agent || false,
                agent_user_id: msg.agent_user_id || null,
                agent_name: msg.agent_name || null,
                agent_avatar_url: msg.agent_avatar_url || null,
                created_at: msg.created_at,
                read_by_agent: msg.read_by_agent || false,
                read_at: msg.read_at
              },
            ];
            
            const sortedMessages = newMessages.sort((a, b) => {
              const timeA = a.created_at ? new Date(a.created_at).getTime() : Date.now();
              const timeB = b.created_at ? new Date(b.created_at).getTime() : Date.now();
              return timeA - timeB;
            });
            
            return sortedMessages;
          });
        } else if (data.type === "session_update" && data.session) {
          // Handle support session updates
          if (data.session.status === "active") {
            console.log("[ChatWidget] Agent joined session");
            setAgentJoined(true);
            setSupportSessionResolved(false);
            // Play sound notification when agent joins
            playNotificationSound();
            // Note: Removed toast notification - the system message in chat is sufficient
          } else if (data.session.status === "resolved") {
            console.log("[ChatWidget] Session resolved");
            setSupportSessionResolved(true);
            setAgentJoined(false);
            toast({
              title: "✅ Conversation resolved",
              description: "This conversation has been resolved. Thank you!",
            });
          }
        } else if (data.type === "message_read" && data.messageId) {
          // Handle read receipt updates
          console.log("[ChatWidget] Message marked as read:", data.messageId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === data.messageId
                ? { ...m, read_by_agent: true, read_at: data.read_at }
                : m
            )
          );
        }
      } catch (error) {
        console.error("[ChatWidget] Error parsing WebSocket message:", error);
      }
    };

    ws.onerror = (error) => {
      console.error("[ChatWidget] WebSocket error:", error);
    };

    ws.onclose = () => {
      console.log("[ChatWidget] WebSocket disconnected");
    };

    return () => {
      console.log("[ChatWidget] Cleaning up WebSocket connection");
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "unsubscribe" }));
        ws.close();
      }
    };
  }, [conversationId, toast]);

  // Subscribe to message updates for read receipts
  useEffect(() => {
    if (!conversationId) return;

    const client = getSupabaseClient();
    if (!client) return;

    console.log("[ChatWidget] Setting up read receipt subscription for conversation:", conversationId);

    const readReceiptChannel = client
      .channel(`read-receipts:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'chat_messages',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload) => {
          console.log("[ChatWidget] Read receipt update:", payload);
          const updatedMsg = payload.new as { id?: string; read_by_agent?: boolean; read_at?: string | null };
          if (updatedMsg.read_by_agent) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === updatedMsg.id
                  ? { ...m, read_by_agent: true, read_at: updatedMsg.read_at }
                  : m
              )
            );
          }
        }
      )
      .subscribe();

    return () => {
      console.log("[ChatWidget] Cleaning up read receipt subscription");
      client.removeChannel(readReceiptChannel);
    };
  }, [conversationId]);

  // Subscribe to typing presence
  useEffect(() => {
    if (!conversationId) return;

    const client = getSupabaseClient();
    if (!client) return;

    console.log("[ChatWidget] Setting up typing broadcast listener for conversation:", conversationId);

    // Use broadcast channel (same channel name as agent side)
    const typingChannel = client.channel(`typing-broadcast:${conversationId}`)
      .on('broadcast', { event: 'typing' }, (payload) => {
        console.log("[ChatWidget] Received typing broadcast:", payload);
        lastAgentPresenceAtRef.current = Date.now();
        const { agentTyping, agentViewing } = payload.payload || {};
        setIsAgentTyping(agentTyping === true);
        setIsAgentViewing(agentViewing === true);
      })
      .subscribe((status) => {
        console.log("[ChatWidget] Typing broadcast channel status:", status);
      });

    return () => {
      console.log("[ChatWidget] Cleaning up typing broadcast channel");
      client.removeChannel(typingChannel);
    };
  }, [conversationId]);

  // Safety: clear stale typing/viewing if the agent leaves without sending a final broadcast
  useEffect(() => {
    if (!conversationId) return;

    lastAgentPresenceAtRef.current = 0;

    const interval = window.setInterval(() => {
      const last = lastAgentPresenceAtRef.current;
      if (!last) return;

      const ageMs = Date.now() - last;

      // Typing should stop quickly
      if (ageMs > 5000) setIsAgentTyping(false);
      // Viewing should stop shortly after if no more activity updates are received
      if (ageMs > 8000) setIsAgentViewing(false);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [conversationId]);

  // Subscribe to support session updates
  useEffect(() => {
    if (!conversationId) return;

    const client = getSupabaseClient();
    if (!client) return;

    console.log("[ChatWidget] Setting up support session subscription for conversation:", conversationId);

    const sessionChannel = client
      .channel(`support-session:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'support_sessions',
          filter: `conversation_id=eq.${conversationId}`
        },
        (payload) => {
          console.log("[ChatWidget] Support session update:", payload);
          const session = payload.new as { status?: string; admin_user_id?: string | null };
          
          // Check if session is resolved
          if (session.status === 'resolved') {
            console.log("[ChatWidget] Session resolved via realtime");
            setSupportSessionResolved(true);
            setSupportSessionReopened(false);
            setAgentJoined(false);
          }
          
          // Check if session was reopened (pending or active after being resolved)
          if (session.status === 'pending' || session.status === 'active') {
            console.log("[ChatWidget] Session reopened/active via realtime, status:", session.status);
            // If we were previously resolved and now pending/active, mark as reopened
            setSupportSessionReopened(supportSessionResolved);
            setSupportSessionResolved(false);
            setHumanRequested(true);
            
            // If active with an agent, mark agent as joined
            if (session.status === 'active' && session.admin_user_id) {
              setAgentJoined(true);
            }
          }
          
          // Check if agent left (admin_user_id became null while still active)
          if (session.status === 'active' && !session.admin_user_id) {
            console.log("[ChatWidget] Agent left the active session");
            setAgentJoined(false);
          }
        }
      )
      .subscribe();

    return () => {
      console.log("[ChatWidget] Cleaning up support session subscription");
      client.removeChannel(sessionChannel);
    };
  }, [conversationId]);

  // Calculate position classes (Tailwind) and inline styles
  // Inline styles ensure correct positioning even before CSS loads
  const positionClasses = useMemo(() => {
    const classes: Record<string, string> = {
      "bottom-right": "bottom-6 right-6",
      "bottom-left": "bottom-6 left-6",
      "top-right": "top-6 right-6",
      "top-left": "top-6 left-6",
    };
    return classes[position];
  }, [position]);

  const positionInlineStyle = useMemo((): React.CSSProperties => {
    const styles: Record<string, React.CSSProperties> = {
      "bottom-right": { bottom: "1.5rem", right: "1.5rem" },
      "bottom-left": { bottom: "1.5rem", left: "1.5rem" },
      "top-right": { top: "1.5rem", right: "1.5rem" },
      "top-left": { top: "1.5rem", left: "1.5rem" },
    };
    return styles[position] || { bottom: "1.5rem", right: "1.5rem" };
  }, [position]);

  // Launcher position supports extended positions (right-edge-peek, etc.)
  // separately from the panel anchor (which is legacy 4-corner only).
  const effectiveLauncherPosition = launcherPosition || position;
  const launcherInlineStyle = useMemo((): React.CSSProperties => {
    switch (effectiveLauncherPosition) {
      case "side-tab-right-center":
        return { top: "50%", right: "-28px", transform: "translateY(-50%)" };
      case "bottom-right-above-cart":
        return { right: "18px", bottom: "155px" };
      case "right-edge-peek":
        return { top: "56%", right: "-24px" };
      case "bottom-left":
        return { bottom: "1.5rem", left: "1.5rem" };
      case "top-right":
        return { top: "1.5rem", right: "1.5rem" };
      case "top-left":
        return { top: "1.5rem", left: "1.5rem" };
      case "bottom-right":
      default:
        return { bottom: "1.5rem", right: "1.5rem" };
    }
  }, [effectiveLauncherPosition]);

  const handleDragStart = (_e: DraggableEvent, data: DraggableData) => {
    dragStartRef.current = { x: data.x, y: data.y };
    // Don't set isDragging yet; wait until movement exceeds a small threshold
  };

  const handleDrag = (_e: DraggableEvent, data: DraggableData) => {
    if (!dragStartRef.current) return;
    const dx = data.x - dragStartRef.current.x;
    const dy = data.y - dragStartRef.current.y;
    const moved = Math.sqrt(dx * dx + dy * dy);
    if (moved > 5 && !isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragStop = (_e: DraggableEvent, data: DraggableData) => {
    if (!dragStartRef.current) return;

    const dx = data.x - dragStartRef.current.x;
    const dy = data.y - dragStartRef.current.y;
    const moved = Math.sqrt(dx * dx + dy * dy);

    // Only persist position if the bubble was actually dragged (not just clicked)
    if (moved > 5) {
      // Clamp position to viewport bounds before saving
      const newPosition = clampPosition({ x: data.x, y: data.y });
      setBubblePosition(newPosition);
      try {
        const storageKey = getBubbleStorageKey();
        if (storageKey) {
          localStorage.setItem(storageKey, JSON.stringify(newPosition));
        }
      } catch (error) {
        console.debug("[ChatWidget] Failed to persist bubble position", error);
      }
    }

    dragStartRef.current = null;
    // Reset dragging state after a short delay to allow click to fire when not actually dragging
    setTimeout(() => setIsDragging(false), 50);
  };
  const handleBubbleClick = () => {
    if (!isDragging) {
      // Trigger haptic feedback on supported devices
      try {
        if (navigator.vibrate) {
          navigator.vibrate(50);
        }
      } catch (error) {
        console.debug('Haptic feedback not available:', error);
      }
      
      setIsOpen(true);
      if (isMobile) setIsFullscreen(true);
      setUnreadAgentMessages(0);
    }
  };

  // Auto-open: used by lazy-load entry to open the widget immediately after activation
  useEffect(() => {
    if (autoOpen) {
      const timer = setTimeout(() => {
        setIsOpen(true);
      }, openDelay || 0);
      return () => clearTimeout(timer);
    }
  }, [autoOpen, openDelay]);

  const createConversation = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return null;

    // Get source domain for tracking widget usage
    const sourceDomain = typeof window !== "undefined" ? window.location.hostname : null;

    // Use invokeWithSession to include visitor session headers
    const { data, error } = await invokeWithSession("create-conversation", {
      body: { sourceDomain, visitorSessionId, widgetId },
    });

    if (data?.id && !error) {
      return data.id as string;
    }

    if (error) {
      console.error("[ChatWidget] create-conversation error:", error);
    }

    // If still failing, surface a friendly error toast in caller
    return null;
  };

  // Fetch all conversations for this visitor
  const fetchConversations = useCallback(async () => {
    if (!widgetId) return;
    
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setIsLoadingConversations(true);
    try {
      const { data, error } = await invokeWithSession("widget-get-conversations", {
        body: { widgetId, visitorSessionId },
      });

      if (error) {
        console.error("[ChatWidget] Error fetching conversations:", error);
        return;
      }

      if (data?.conversations) {
        setConversations(data.conversations);
        console.log("[ChatWidget] Fetched", data.conversations.length, "conversations");
      }
    } catch (err) {
      console.error("[ChatWidget] Exception fetching conversations:", err);
    } finally {
      setIsLoadingConversations(false);
    }
  }, [widgetId, visitorSessionId]);

  // Handle switching to a different conversation
  const handleConversationSwitch = useCallback((targetConversationId: string) => {
    console.log("[ChatWidget] Switching to conversation:", targetConversationId);
    
    // Clear current messages
    setMessages([]);
    
    // Reset conversation state
    setHumanRequested(false);
    setAgentJoined(false);
    setSupportSessionResolved(false);
    
    // Set the new conversation ID
    setConversationId(targetConversationId);
    
    // Persist to localStorage
    if (typeof window !== "undefined") {
      const storageKey = `zh_conv_${window.location.hostname}`;
      localStorage.setItem(storageKey, targetConversationId);
    }
    
    // Switch to conversation view
    setChatView("conversation");
  }, []);

  // Handle starting a new conversation
  const handleStartNewConversation = useCallback(async () => {
    console.log("[ChatWidget] Starting new conversation");
    
    // Clear current state
    setMessages([]);
    setConversationId(null);
    setHumanRequested(false);
    setAgentJoined(false);
    setSupportSessionResolved(false);
    
    // Clear from localStorage
    if (typeof window !== "undefined") {
      const storageKey = `zh_conv_${window.location.hostname}`;
      localStorage.removeItem(storageKey);
    }
    
    // Switch to conversation view (will show welcome message)
    setChatView("conversation");
  }, []);

  const handleDeleteConversation = useCallback(async (targetConversationId: string) => {
    console.log("[ChatWidget] Deleting conversation:", targetConversationId);
    
    try {
      const { data, error } = await invokeWithSession("delete-conversation", {
        body: { conversationId: targetConversationId, visitorSessionId },
      });

      if (error) {
        console.error("[ChatWidget] Error deleting conversation:", error);
        toast({
          title: "Error",
          description: "Failed to delete conversation",
          variant: "destructive",
        });
        return;
      }

      // Remove from local state
      setConversations(prev => prev.filter(c => c.id !== targetConversationId));
      
      // If we deleted the current conversation, clear it
      if (conversationId === targetConversationId) {
        setMessages([]);
        setConversationId(null);
        setHumanRequested(false);
        setAgentJoined(false);
        setSupportSessionResolved(false);
        
        if (typeof window !== "undefined") {
          const storageKey = `zh_conv_${window.location.hostname}`;
          localStorage.removeItem(storageKey);
        }
      }

      toast({
        title: "Deleted",
        description: "Conversation removed",
      });
      
      console.log("[ChatWidget] Conversation deleted successfully");
    } catch (err) {
      console.error("[ChatWidget] Exception deleting conversation:", err);
      toast({
        title: "Error",
        description: "Failed to delete conversation",
        variant: "destructive",
      });
    }
  }, [visitorSessionId, conversationId, toast]);

  // Navigate to inbox view
  const handleShowInbox = useCallback(() => {
    fetchConversations();
    setChatView("inbox");
  }, [fetchConversations]);

  const handleDownloadTranscript = useCallback(() => {
    if (!messages || messages.length === 0) {
      toast({ title: "No transcript", description: "There are no messages to download yet." });
      return;
    }
    const titleLine = widgetTitle || "Chat transcript";
    const pageUrl = typeof window !== "undefined" ? window.location.href : "";
    const header = [
      `Transcript: ${titleLine}`,
      conversationId ? `Conversation ID: ${conversationId}` : null,
      `Exported: ${new Date().toISOString()}`,
      pageUrl ? `Page: ${pageUrl}` : null,
      "",
      "----------------------------------------",
      "",
    ].filter(Boolean).join("\n");

    const lines = messages.map((m) => {
      const ts = m.created_at ? new Date(m.created_at).toISOString() : "";
      const roleLabel = m.role === "user"
        ? "Visitor"
        : m.role === "assistant"
          ? (m.is_human_agent ? (m.agent_name || "Agent") : "Assistant")
          : "System";
      const body = (m.content || "").replace(/\r\n/g, "\n");
      const attach = m.attachment_url
        ? `\n[Attachment: ${m.attachment_name || m.attachment_url}]`
        : "";
      return `[${ts}] ${roleLabel}:\n${body}${attach}`;
    }).join("\n\n");

    const blob = new Blob([header + lines + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const datePart = new Date().toISOString().slice(0, 10);
    const idPart = conversationId ? conversationId.slice(0, 8) : datePart;
    const slug = ((widgetTitle || "chat").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "chat");
    a.href = url;
    a.download = `${slug}-transcript-${idPart}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [messages, widgetTitle, conversationId, toast]);

  const canDownloadTranscript = messages.length > 0;




  // Fetch conversations list when widget opens or widgetId becomes available
  useEffect(() => {
    if (isOpen && widgetId) {
      fetchConversations();
    }
  }, [isOpen, widgetId, fetchConversations]);

  // When session is resolved, refresh conversations and optionally show inbox
  useEffect(() => {
    if (supportSessionResolved && widgetId) {
      // Refresh conversations list in background
      fetchConversations();
    }
  }, [supportSessionResolved, widgetId, fetchConversations]);

  const saveMessage = async (
    role: "user" | "assistant",
    content: string,
    convId: string,
    attachment?: {
      url: string;
      name: string;
      type: string;
      size: number;
    },
    clientMessageId?: string
  ): Promise<boolean> => {
    const supabase = getSupabaseClient();
    if (!supabase) return false;

    try {
      const { data, error } = await invokeWithSession("widget-send-message", {
        body: {
          conversationId: convId,
          role,
          content,
          ...(clientMessageId ? { clientMessageId } : {}),
          attachment_url: attachment?.url,
          attachment_name: attachment?.name,
          attachment_type: attachment?.type,
          attachment_size: attachment?.size,
        },
      });
      
      if (error) {
        console.error("[ChatWidget] widget-send-message error:", error);
        
        // If session doesn't own the conversation, clear it and start fresh
        if (error.message?.includes("Unauthorized") || error.message?.includes("403")) {
          console.log("[ChatWidget] Session mismatch detected, clearing invalid conversation");
          if (typeof window !== "undefined") {
            const storageKey = `zh_conv_${window.location.hostname}`;
            localStorage.removeItem(storageKey);
          }
          setConversationId(null);
          toast({
            title: "Session Expired",
            description: "Your chat session has expired. Starting a new conversation.",
          });
        }
        return false;
      }
      return true;
    } catch (error) {
      console.error("[ChatWidget] widget-send-message exception:", error);
      return false;
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!conversationId) return;
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (!conversationId) {
      toast({ title: "Please start a conversation first", variant: "destructive" });
      return;
    }

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      handleMultipleFiles(files);
    }
  };

  const handleFileUpload = async (file: File, fileId: string) => {
    if (!conversationId) {
      toast({ title: "Please start a conversation first", variant: "destructive" });
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast({ title: "File size must be less than 10MB", variant: "destructive" });
      setUploadProgress(prev => {
        const newMap = new Map(prev);
        newMap.delete(fileId);
        return newMap;
      });
      return;
    }

    try {
      // Simulate progress updates (Supabase doesn't provide upload progress out of the box)
      const progressInterval = setInterval(() => {
        setUploadProgress(prev => {
          const newMap = new Map(prev);
          const current = newMap.get(fileId);
          if (current && current.progress < 90) {
            newMap.set(fileId, { ...current, progress: current.progress + 10 });
          }
          return newMap;
        });
      }, 200);

      // The backend checks the visitor's signed session and the file, then stores it.
      let uploaded: UploadedAttachment;
      try {
        uploaded = await uploadAttachment(file, { conversationId }, invokeWithSession, getSupabaseUrl());
      } finally {
        clearInterval(progressInterval);
      }
      const fileName = uploaded.path;
      const attachmentUrl = uploaded.signedUrl;

      // Set to 100%
      setUploadProgress(prev => {
        const newMap = new Map(prev);
        const current = newMap.get(fileId);
        if (current) {
          newMap.set(fileId, { ...current, progress: 100 });
        }
        return newMap;
      });

      // Add message with attachment to UI
      const attachmentMessage: Message = {
        role: "user",
        content: `📎 ${file.name}`,
        created_at: new Date().toISOString(),
        attachment_url: attachmentUrl,
        attachment_name: file.name,
        attachment_type: file.type,
        attachment_size: file.size,
      };

      setMessages((prev) => [...prev, attachmentMessage]);

      // Save to database with storage path (not full URL) for future signed URL generation
      await saveMessage("user", `Shared a file: ${file.name}`, conversationId, {
        url: fileName, // Store the path, not the full URL
        name: file.name,
        type: file.type,
        size: file.size,
      });

      // Remove from progress after a short delay
      setTimeout(() => {
        setUploadProgress(prev => {
          const newMap = new Map(prev);
          newMap.delete(fileId);
          return newMap;
        });
      }, 1000);
    } catch (error) {
      console.error("Error uploading file:", error);
      toast({ title: `Failed to upload ${file.name}`, variant: "destructive" });
      setUploadProgress(prev => {
        const newMap = new Map(prev);
        newMap.delete(fileId);
        return newMap;
      });
    }
  };

  const handleMultipleFiles = async (files: FileList) => {
    if (!conversationId) {
      toast({ title: "Please start a conversation first", variant: "destructive" });
      return;
    }

    setUploadingFile(true);
    const fileArray = Array.from(files);
    const timestamp = Date.now();
    
    // Initialize progress for all files with consistent IDs
    const newProgress = new Map<string, { name: string; progress: number; size: number }>();
    fileArray.forEach((file, index) => {
      const fileId = `${timestamp}-${index}`;
      newProgress.set(fileId, { name: file.name, progress: 0, size: file.size });
    });
    setUploadProgress(newProgress);

    // Upload all files in parallel using the same IDs
    const uploadPromises = fileArray.map((file, index) => {
      const fileId = `${timestamp}-${index}`;
      return handleFileUpload(file, fileId);
    });

    await Promise.all(uploadPromises);
    setUploadingFile(false);
    toast({ title: `${fileArray.length} file(s) uploaded successfully` });
  };

  const handleSend = async (overrideText?: string, retry?: { clientMessageId: string }) => {
    const textToSend = (overrideText ?? input).trim();
    if (!textToSend || isLoading) return;
    // One id per visitor message; a retry re-sends the SAME id so the server
    // never stores the message twice nor generates a second reply.
    const clientMessageId = retry?.clientMessageId || newClientMessageId();

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const userMessage = textToSend;
    if (!overrideText) setInput("");
    setIsLoading(true); // Always set to prevent spam

    if (retry) {
      // Remove the failed-turn bubble; the user message is already shown.
      setMessages((prev) => prev.filter((m) => m.failedTurn?.clientMessageId !== clientMessageId));
    } else {
      // Add user message to UI
      setMessages((prev) => [...prev, { role: "user", content: userMessage, created_at: new Date().toISOString() }]);
    }

    // Check if there's an active support session and determine if AI should show thinking indicator
    let shouldShowThinking = true;
    if (conversationId) {
      try {
        const { data: activeSupport } = await supabase
          .from('support_sessions')
          .select('*')
          .eq('conversation_id', conversationId)
          .eq('status', 'active')
          .maybeSingle();

        if (activeSupport) {
          const timeSinceLastReminder = activeSupport.last_reminder_at 
            ? Date.now() - new Date(activeSupport.last_reminder_at).getTime()
            : Date.now() - new Date(activeSupport.created_at).getTime();
          
          const oneMinuteInMs = 60 * 1000;
          shouldShowThinking = timeSinceLastReminder >= oneMinuteInMs;
        }
      } catch (error) {
        console.error('Error checking support session:', error);
      }
    }

    setShouldShowAiThinking(shouldShowThinking);

    try {
      // Create conversation if doesn't exist
      let convId = conversationId;
      if (!convId) {
        convId = await createConversation();
        if (!convId) throw new Error("Failed to create conversation");
        setConversationId(convId);

        // Persist to localStorage
        if (typeof window !== "undefined") {
          const storageKey = `zh_conv_${window.location.hostname}`;
          localStorage.setItem(storageKey, convId);
          console.log("[ChatWidget] Saved conversation to localStorage:", convId);
        }
      }

      // Save user message in background — don't block the AI streaming call
      // (idempotent server-side via clientMessageId, so a retry never duplicates it)
      const savePromise = saveMessage("user", userMessage, convId, undefined, clientMessageId);

      // Start knowledge search indicator with delay if widget has knowledge base
      let knowledgeSearchTimer: ReturnType<typeof setTimeout> | null = null;
      if (hasKnowledgeBase) {
        // Show search status after 600ms delay (only if still loading)
        knowledgeSearchTimer = setTimeout(() => {
          setIsSearchingKnowledge(true);
        }, 600);
      }

      // Call AI chat function with streaming support
      const domain = window.location.hostname;
      
      // Don't add placeholder yet — it's added on first delta to avoid duplicate "AI Assistant" label
      let streamPlaceholderAdded = false;
      let receivedDelta = false;

      try {
        await invokeStreamingWithSession("ai-chat", {
          message: userMessage,
          conversationId: convId,
          domain: domain,
          widgetId: widgetId,
          clientMessageId,
        }, {
          onMeta: (meta) => {
            if (meta.isSearchingKnowledge) {
              setIsSearchingKnowledge(true);
            }
          },
          onDelta: (chunk) => {
            receivedDelta = true;
            // Clear knowledge search indicator on first content
            if (knowledgeSearchTimer) {
              clearTimeout(knowledgeSearchTimer);
              knowledgeSearchTimer = null;
            }
            setIsSearchingKnowledge(false);
            setShouldShowAiThinking(false);
            
            // Add placeholder message on first delta to avoid duplicate "AI Assistant" label
            if (!streamPlaceholderAdded) {
              streamPlaceholderAdded = true;
              setMessages((prev) => [...prev, { role: "assistant", content: chunk, created_at: new Date().toISOString() }]);
            } else {
              // Append chunk to the last assistant message
              setMessages((prev) => {
                const lastIdx = prev.length - 1;
                if (lastIdx >= 0 && prev[lastIdx].role === "assistant" && !prev[lastIdx].id) {
                  const updated = [...prev];
                  updated[lastIdx] = { ...updated[lastIdx], content: updated[lastIdx].content + chunk };
                  return updated;
                }
                return prev;
              });
            }
          },
          onDone: (fullContent) => {
            // Replace the streaming message with the final sanitized content
            setMessages((prev) => {
              const lastIdx = prev.length - 1;
              if (lastIdx >= 0 && prev[lastIdx].role === "assistant" && !prev[lastIdx].id) {
                const updated = [...prev];
                updated[lastIdx] = { ...updated[lastIdx], content: fullContent };
                return updated;
              }
              return prev;
            });
          },
          onError: (error) => {
            throw error;
          },
        });
      } catch (streamError) {
        if (decideStreamRecovery(receivedDelta) === "fetch_persisted_reply") {
          // The server already generated (and persists) this reply — never ask the
          // model again. Reload the persisted messages instead.
          console.warn('[ChatWidget] Stream broke after deltas; loading persisted reply:', getErrorMessage(streamError, ''));
          if (knowledgeSearchTimer) clearTimeout(knowledgeSearchTimer);
          setTimeout(() => { fetchConversationHistory(convId as string, true); }, 1500);
          await savePromise;
          return;
        }
        // No delta received: fall back to non-streaming invoke with the SAME
        // clientMessageId (the server replays a reply that already exists).
        console.warn('[ChatWidget] Streaming failed, falling back to invoke:', getErrorMessage(streamError, ''));
        
        // Remove empty streaming placeholder
        setMessages((prev) => prev.filter((m) => !(m.role === "assistant" && !m.id && m.content === "")));
        
        const { data, error } = await invokeWithSession("ai-chat", {
          body: {
            message: userMessage,
            conversationId: convId,
            domain: domain,
            widgetId: widgetId,
            clientMessageId,
          },
        });

        if (knowledgeSearchTimer) clearTimeout(knowledgeSearchTimer);
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (!data?.silent && !(typeof data?.response === 'string' && data.response.trim())) {
          throw new Error('Empty reply');
        }

        const aiResponse = data.response;
        const isSilent = data.silent === true;
        
        if (data.restoredTickets && widgetId) {
          const { email, tickets, conversationId: restoredConvId } = data.restoredTickets;
          if (email && tickets) {
            storeTickets(widgetId, tickets, email);
            if (restoredConvId) {
              setConversationId(restoredConvId);
              const storageKey = `zh_conv_${window.location.hostname}`;
              localStorage.setItem(storageKey, restoredConvId);
              fetchConversationHistory(restoredConvId, true);
            }
          }
        }
        
        if (isSilent) {
          setMessages((prev) => [...prev, { 
            role: 'system' as const, 
            content: 'Agent will respond shortly...',
            created_at: new Date().toISOString()
          }]);
        }

        // NOTE: Do NOT add the assistant response optimistically here.
        // The edge function persists the message to DB, which triggers the Realtime
        // subscription (see channel setup above) to deliver it — avoiding duplicates.
        // The Realtime dedup logic (filter by id + no-id placeholder removal) handles
        // any streaming placeholder cleanup automatically.
      }

      // Await the background save to catch any errors (e.g. session mismatch)
      await savePromise;
    } catch (error) {
      console.error("Chat error:", error);
      // Inline bubble with a retry action instead of only a toast.
      setMessages((prev) => [
        ...prev.filter((m) => !(m.role === "assistant" && !m.id && m.content === "")),
        {
          role: "system" as const,
          content: failedStrings.msg,
          created_at: new Date().toISOString(),
          failedTurn: { text: userMessage, clientMessageId },
        },
      ]);
    } finally {
      setIsLoading(false);
      setShouldShowAiThinking(false);
      setIsSearchingKnowledge(false);
      // Refocus input after sending message
      setTimeout(() => textInputRef.current?.focus(), 50);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCloseChat = async () => {
    // Simply close the chat - no automatic email sending
    // Emails are sent via:
    // 1. Daily recap cron job (send-daily-recap)
    // 2. When visitor explicitly requests human support (request-human-support)
    // 3. When visitor requests a transcript via email (handleSendEmailSummary)
    console.log("[ChatWidget] Chat closed - no automatic email sent");
    closePanel();
  };

  const handleSendEmailSummary = async () => {
    if (!userEmail.trim()) {
      toast({
        title: "Email Required",
        description: "Please enter your email address",
        variant: "destructive",
      });
      return;
    }

    if (!conversationId) {
      toast({
        title: "No Conversation",
        description: "Please start a conversation first",
        variant: "destructive",
      });
      return;
    }

    setIsSendingEmail(true);
    try {
      console.log("[ChatWidget] Sending email summary for conversation:", conversationId);
      console.log("[ChatWidget] User email:", userEmail.trim());
      
      // Get the Supabase client
      const supabase = getSupabaseClient();
      if (!supabase) {
        console.error("[ChatWidget] Supabase client not initialized");
        throw new Error("Chat service not initialized");
      }
      
      console.log("[ChatWidget] Invoking send-chat-summary function...");
      // Sent with the signed visitor session: the server only emails a
      // transcript to the visitor who owns the conversation.
      const { data, error } = await invokeWithSession("send-chat-summary", {
        body: {
          conversationId,
          userEmail: userEmail.trim(),
        },
      });

      console.log("[ChatWidget] Email send response:", { data, error });

      if (error) {
        console.error("[ChatWidget] Error from send-chat-summary:", error);
        throw error;
      }

      toast({
        title: "Email Sent!",
        description: "Check your inbox for the chat summary",
      });
      setEmailDialogOpen(false);
      setUserEmail("");
    } catch (error) {
      console.error("[ChatWidget] Error sending email:", error);
      toast({
        title: "Failed to Send",
        description: getErrorMessage(error, "Could not send the email. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleRequestHuman = async () => {
    console.log("[ChatWidget] Human support requested");
    console.log("[ChatWidget] Owner plan features:", effectivePlanFeatures);
    console.log("[ChatWidget] Message count:", messages.length);

    // Note: Plan eligibility is checked on backend - visitors should never see upgrade prompts
    // The backend will handle plan validation and return appropriate errors if needed

    // Check local state first
    if (messages.length === 0) {
      console.log("[ChatWidget] No messages in local state");

      // Double-check database to ensure we're not missing messages
      if (conversationId) {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { data: dbMessages, error } = await supabase
            .from("chat_messages")
            .select("id")
            .eq("conversation_id", conversationId)
            .limit(1);

          if (error) {
            console.error("[ChatWidget] Error checking messages:", error);
          }

          if (!dbMessages || dbMessages.length === 0) {
            console.log("[ChatWidget] No messages in database either");
            toast({
              title: "Start a Conversation First",
              description: "Please send at least one message before requesting human support",
              variant: "destructive",
            });
            return;
          }
        }
      } else {
        // No conversation ID means definitely no messages
        toast({
          title: "Start a Conversation First",
          description: "Please send at least one message before requesting human support",
          variant: "destructive",
        });
        return;
      }
    }

    console.log("[ChatWidget] Opening human support dialog");
    setHumanSupportDialogOpen(true);
  };

  const handleSendHumanRequest = async () => {
    if (!supportEmail.trim()) {
      toast({
        title: "Email Required",
        description: "Please enter your email so we can contact you",
        variant: "destructive",
      });
      return;
    }

    if (!conversationId) {
      console.error("[ChatWidget] No conversation ID available");
      toast({
        title: "Error",
        description: "No active conversation found. Please send a message first.",
        variant: "destructive",
      });
      return;
    }

    console.log("[ChatWidget] Sending human support request...");
    console.log("[ChatWidget] Conversation ID:", conversationId);
    console.log("[ChatWidget] User email:", supportEmail);

    try {
      const { data, error } = await invokeWithSession("request-human-support", {
        body: {
          conversationId,
          userEmail: supportEmail.trim(),
          clientMessages: messages.slice(-50).map((m) => ({ role: m.role, content: m.content })),
        },
      });

      if (error) {
        console.error("[ChatWidget] Error from request-human-support function:", error);
        throw new Error(error.message || "Failed to send support request");
      }

      if (data?.error) {
        console.error("[ChatWidget] Error in response data:", data.error);
        throw new Error(data.error);
      }

      console.log("[ChatWidget] Human support request sent successfully");

      const wasAlreadyRequested = humanRequested;
      setHumanRequested(true);
      setSupportSessionResolved(false); // Reset resolved state - session is now pending again
      setHumanSupportDialogOpen(false);
      setSupportEmail("");

      const message = wasAlreadyRequested
        ? "I've notified our team again about your support request. They'll reach out shortly!"
        : effectivePlanFeatures.has_advanced_support
        ? "I've forwarded your conversation to our support team and store owner. They'll reach out shortly!"
        : "I've forwarded your conversation to our team. Someone will reach out to you shortly!";

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: message,
          created_at: new Date().toISOString(),
        },
      ]);

      // No refetch needed; realtime WebSocket will deliver updates

      toast({
        title: wasAlreadyRequested ? "Support Requested Again!" : effectivePlanFeatures.has_advanced_support ? "Advanced Support Requested!" : "Request Sent!",
        description: wasAlreadyRequested
          ? "We've notified our team again. An agent will join shortly."
          : effectivePlanFeatures.has_advanced_support
          ? "Our team and store owner will follow up soon"
          : "Our team will follow up with you soon",
      });
    } catch (error) {
      console.error("[ChatWidget] Error requesting human support:", error);
      toast({
        title: "Request Failed",
        description: getErrorMessage(error, "Could not send your request. Please try again."),
        variant: "destructive",
      });
    }
  };

  // Load Google Font if specified
  useEffect(() => {
    if (!widgetFont) return;
    const fontId = `zh-font-${widgetFont.replace(/\s+/g, '-')}`;
    if (document.getElementById(fontId)) return;
    const link = document.createElement('link');
    link.id = fontId;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(widgetFont)}:wght@300;400;500;600;700&display=swap`;
    document.head.appendChild(link);
  }, [widgetFont]);

  const fontStyle = widgetFont ? { fontFamily: `'${widgetFont}', sans-serif` } : {};

  // Render the launcher based on variant
  const renderBubbleLauncher = () => {
    if (widgetVariant === 'text-bar') {
      return (
        <button
          onClick={handleBubbleClick}
          className="px-5 py-3 rounded-2xl shadow-lg cursor-pointer touch-manipulation transition-transform hover:scale-105 active:scale-95 relative"
          style={{
            backgroundColor: primaryColor,
            color: "white",
            pointerEvents: "auto",
            border: "none",
            fontSize: "14px",
            fontWeight: 500,
            ...fontStyle,
          }}
          aria-label="Open chat widget"
        >
          Let me know if you need help
          {unreadAgentMessages > 0 && (
            <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
              {unreadAgentMessages}
            </span>
          )}
        </button>
      );
    }

    if (widgetVariant === 'pill') {
      return (
        <button
          onClick={handleBubbleClick}
          className="px-4 py-2.5 rounded-full shadow-lg cursor-pointer touch-manipulation transition-transform hover:scale-105 active:scale-95 flex items-center gap-2 relative"
          style={{
            backgroundColor: primaryColor,
            color: "white",
            pointerEvents: "auto",
            border: "none",
            fontSize: "13px",
            fontWeight: 500,
            ...fontStyle,
          }}
          aria-label="Open chat widget"
        >
          <MessageCircle className="h-5 w-5" />
          <span>Chat with us</span>
          {unreadAgentMessages > 0 && (
            <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
              {unreadAgentMessages}
            </span>
          )}
        </button>
      );
    }

    // Dark minimal: chevron-down launcher (skipped for extended positions
    // so right-edge-peek / above-cart / side-tab keep the chat-bubble icon
    // consistent with the loader placeholder and WidgetLauncher).
    if (
      isDarkMinimal &&
      effectiveLauncherPosition !== "right-edge-peek" &&
      effectiveLauncherPosition !== "bottom-right-above-cart" &&
      effectiveLauncherPosition !== "side-tab-right-center"
    ) {
      return (
        <button
          onClick={handleBubbleClick}
          className="rounded-full shadow-lg cursor-pointer touch-manipulation flex items-center justify-center relative"
          style={{
            width: BUBBLE_SIZE,
            height: BUBBLE_SIZE,
            backgroundColor: primaryColor,
            color: "white",
            pointerEvents: "auto",
            border: "none",
          }}
          aria-label="Open chat widget"
        >
          <MessageCircle style={{ width: 24, height: 24 }} />
          {unreadAgentMessages > 0 && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
              {unreadAgentMessages}
            </span>
          )}
        </button>
      );
    }


    // Extended launcher positions render with their approved shape/size.
    // All shape-critical CSS is inline so it survives even before Tailwind loads.
    if (effectiveLauncherPosition === "right-edge-peek") {
      return (
        <button
          onClick={handleBubbleClick}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: 52, height: 52, minWidth: 52, minHeight: 52,
            borderRadius: "9999px", aspectRatio: "1 / 1", overflow: "hidden",
            backgroundColor: primaryColor, color: "white",
            pointerEvents: "auto", border: "none", cursor: "pointer",
            boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
            paddingRight: 18,
            position: "relative",
          }}
          aria-label="Open chat widget"
        >
          <MessageCircle style={{ width: 20, height: 20 }} />
          {unreadAgentMessages > 0 && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
              {unreadAgentMessages}
            </span>
          )}
        </button>
      );
    }

    if (effectiveLauncherPosition === "bottom-right-above-cart") {
      return (
        <button
          onClick={handleBubbleClick}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: 48, height: 48, minWidth: 48, minHeight: 48,
            borderRadius: "9999px", aspectRatio: "1 / 1", overflow: "hidden",
            backgroundColor: primaryColor, color: "white",
            pointerEvents: "auto", border: "none", cursor: "pointer",
            boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
            position: "relative",
          }}
          aria-label="Open chat widget"
        >
          <MessageCircle style={{ width: 22, height: 22 }} />
          {unreadAgentMessages > 0 && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
              {unreadAgentMessages}
            </span>
          )}
        </button>
      );
    }

    if (effectiveLauncherPosition === "side-tab-right-center") {
      return (
        <button
          onClick={handleBubbleClick}
          style={{
            display: "flex", alignItems: "center", justifyContent: "flex-start",
            width: 64, height: 64, minWidth: 64, minHeight: 64,
            borderRadius: "9999px", aspectRatio: "1 / 1", overflow: "hidden",
            backgroundColor: primaryColor, color: "white",
            pointerEvents: "auto", border: "none", cursor: "pointer",
            boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1)",
            paddingLeft: 10,
            position: "relative",
          }}
          aria-label="Open chat widget"
        >
          <MessageCircle style={{ width: 22, height: 22 }} />
        </button>
      );
    }

    // Default: bubble
    return (
      <button
        onClick={handleBubbleClick}
        className="rounded-full shadow-lg cursor-pointer touch-manipulation flex items-center justify-center relative"
        style={{
          width: BUBBLE_SIZE,
          height: BUBBLE_SIZE,
          backgroundColor: primaryColor,
          color: "white",
          pointerEvents: "auto",
          border: "none",
        }}
        aria-label="Open chat widget"
      >
        <MessageCircle style={{ width: 24, height: 24 }} />
        {unreadAgentMessages > 0 && (
          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs font-bold rounded-full h-6 w-6 flex items-center justify-center animate-pulse">
            {unreadAgentMessages}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {/* Chat Icon Button - Draggable */}
{!isOpen && (() => {
  // Extended positions (e.g. right-edge-peek, side-tab, above-cart) override
  // the legacy 4-corner drag behavior on both mobile and desktop.
  const isExtendedPos = effectiveLauncherPosition === "right-edge-peek"
    || effectiveLauncherPosition === "side-tab-right-center"
    || effectiveLauncherPosition === "bottom-right-above-cart";
  if (isMobile || isExtendedPos) {
    return (
      <div data-zh={zh('launcher')} data-zh-pos={isAtlas ? effectiveLauncherPosition : undefined} style={{ position: "fixed", zIndex: 2147483647, ...launcherInlineStyle }}>
        {renderBubbleLauncher()}
      </div>
    );
  }
  return (
    <Draggable
      position={bubblePosition}
      bounds={{
        left: SAFE_MARGIN,
        top: SAFE_MARGIN,
        right: typeof window !== "undefined" ? window.innerWidth - BUBBLE_SIZE - SAFE_MARGIN : 0,
        bottom: typeof window !== "undefined" ? window.innerHeight - BUBBLE_SIZE - SAFE_MARGIN : 0,
      }}
      onStart={handleDragStart}
      onDrag={handleDrag}
      onStop={handleDragStop}
    >
      <div className="fixed" data-zh={zh('launcher')} style={{ zIndex: 2147483647, top: 0, left: 0 }}>
        {renderBubbleLauncher()}
      </div>
    </Draggable>
  );
})()}
      {/* Chat Window */}
      {isOpen && (
        <div
          ref={widgetRef}
          data-zh={zh('panel')}
          data-zh-fs={isAtlas && isFullscreen ? 'true' : undefined}
          data-zh-pos={isAtlas ? position : undefined}
          data-zh-closing={isAtlas && isClosing ? 'true' : undefined}
          className={`fixed ${isFullscreen ? 'inset-0' : ''} shadow-2xl flex flex-col transition-all duration-300 ${
            isDragging ? 'ring-4 ring-offset-2' : ''
          }`}
          style={{
            zIndex: 2147483647,
            backgroundColor: isDarkMinimal ? dm.bg : "#ffffff",
            pointerEvents: "auto",
            width: isFullscreen ? "100vw" : "min(384px, calc(100vw - 24px))",
            height: isFullscreen ? "100dvh" : "min(600px, calc(100dvh - 24px))",
            maxHeight: isFullscreen ? "100dvh" : "min(600px, calc(100dvh - 24px))",
            borderRadius: isFullscreen ? "0" : isDarkMinimal ? "1.25rem" : "0.5rem",
            border: isDarkMinimal ? '1px solid rgba(255,255,255,0.08)' : '1px solid #e5e7eb',
            paddingBottom: isFullscreen ? "env(safe-area-inset-bottom, 0px)" : undefined,
            ...(isDragging ? { '--tw-ring-color': primaryColor } as React.CSSProperties : {}),
            ...(isFullscreen ? {} : positionInlineStyle),
          }}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          {/* Header */}
          <div data-zh={zh('header')} className="flex items-center justify-between p-4" style={{ backgroundColor: isDarkMinimal ? dm.headerBg : "#ffffff", borderBottom: isDarkMinimal ? 'none' : '1px solid #e5e7eb', borderRadius: isDarkMinimal ? '1.25rem 1.25rem 0 0' : undefined }}>
            <div className="flex items-center gap-2">
              {isDarkMinimal ? (
                <div data-zh={zh('avatar')} className="h-8 w-8 rounded-full flex items-center justify-center" style={{ backgroundColor: primaryColor, ...(isAtlas ? { position: 'relative' } : {}) }}>
                  <MessageCircle className="h-4 w-4 text-white" />
                  {isAtlas && supportOnline && <span data-zh="online-dot" aria-hidden="true" />}
                </div>
              ) : (
                <MessageCircle className="h-5 w-5" style={{ color: primaryColor }} />
              )}
              <h3 data-zh={zh('title')} className="font-semibold" style={{ color: isDarkMinimal ? dm.text : '#111827' }}>{widgetTitle || (whiteLabel ? (brandName || "Assistant") : "ZeroHassle Advisor")}</h3>
            </div>
            <div className="flex items-center gap-1">
              {/* Show human agent indicator only when a human agent is actively involved */}
              {(agentJoined || messages.some(m => m.is_human_agent)) && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium mr-1" style={{ backgroundColor: "#dbeafe", color: primaryColor }}>
                  <span>👤</span>
                  <span className="hidden sm:inline">Agent</span>
                </div>
              )}
              {isAgentViewing && (
                <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium mr-1" style={{ backgroundColor: "#d1fae5", color: "#059669" }}>
                  <Eye className="h-2.5 w-2.5" />
                  <span className="hidden sm:inline">viewing</span>
                </div>
              )}
              {messages.length > 0 && (
                <Dialog open={emailDialogOpen} onOpenChange={setEmailDialogOpen}>
                  <DialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Get chat summary"
                      className={isDarkMinimal ? "text-gray-400 hover:text-gray-200" : "text-gray-700 hover:text-gray-900"}
                    >
                      <Mail className="h-4 w-4" style={isDarkMinimal ? { color: '#9ca3af' } : undefined} />
                    </Button>
                  </DialogTrigger>
                  <DialogContent 
                    style={{ zIndex: 2147483647 }} 
                    className="bg-white border-gray-200"
                    onPointerDownOutside={(e) => e.preventDefault()}
                  >
                    <DialogHeader className="pr-8">
                      <DialogTitle className="text-gray-900">Get Chat Summary</DialogTitle>
                      <DialogDescription className="text-gray-600">
                        Enter your email to receive a summary of this conversation. We'll also send it to our sales team
                        for follow-up.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 py-4">
                      <Input
                        type="email"
                        placeholder="your@email.com"
                        value={userEmail}
                        onChange={(e) => setUserEmail(e.target.value)}
                        onKeyPress={(e) => {
                          if (e.key === "Enter") {
                            handleSendEmailSummary();
                          }
                        }}
                        className="bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
                      />
                      <Button onClick={handleSendEmailSummary} disabled={!userEmail.trim() || isSendingEmail}>
                        {isSendingEmail ? "Sending..." : "Send Summary"}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
              {isDarkMinimal && (
                <div className="relative">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="More options"
                    onClick={() => setMenuOpen(!menuOpen)}
                    className="text-gray-400 hover:text-gray-200"
                  >
                    <MoreHorizontal className="h-4 w-4" style={{ color: '#9ca3af' }} />
                  </Button>
                  {menuOpen && (
                    <>
                      <div className="fixed inset-0" style={{ zIndex: 9998 }} onClick={() => setMenuOpen(false)} />
                      <div
                        className="absolute right-0 top-full mt-1.5 rounded-xl shadow-2xl overflow-hidden"
                        style={{
                          backgroundColor: '#1e2140',
                          border: '1px solid rgba(255,255,255,0.08)',
                          zIndex: 2147483647,
                          minWidth: 200,
                        }}
                      >
                         <div style={{ padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <button
                            className="w-full flex items-center text-left transition-colors"
                            style={{ color: '#e5e7eb', gap: '12px', padding: '12px 16px', fontSize: '13px', borderRadius: '8px', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', display: 'flex', alignItems: 'center' }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.07)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            onClick={(e) => { e.stopPropagation(); setMenuOpen(false); handleStartNewConversation(); }}
                          >
                            <SquarePen className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                            Start a new chat
                          </button>
                          <button
                            className="w-full flex items-center text-left transition-colors"
                            style={{ color: '#e5e7eb', gap: '12px', padding: '12px 16px', fontSize: '13px', borderRadius: '8px', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', display: 'flex', alignItems: 'center' }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.07)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpen(false);
                              setMessages([]);
                              setConversationId(null);
                              setHumanRequested(false);
                              setAgentJoined(false);
                              setSupportSessionResolved(false);
                              setSupportSessionReopened(false);
                            }}
                          >
                            <X className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                            End chat
                          </button>
                          <button
                            className="w-full flex items-center text-left transition-colors"
                            style={{ color: '#e5e7eb', gap: '12px', padding: '12px 16px', fontSize: '13px', borderRadius: '8px', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', display: 'flex', alignItems: 'center' }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.07)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            onClick={(e) => { e.stopPropagation(); setMenuOpen(false); handleShowInbox(); }}
                          >
                            <Clock className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                            View recent chats
                          </button>
                          {canDownloadTranscript && (
                            <button
                              className="w-full flex items-center text-left transition-colors"
                              style={{ color: '#e5e7eb', gap: '12px', padding: '12px 16px', fontSize: '13px', borderRadius: '8px', background: 'transparent', border: 'none', cursor: messages.length === 0 ? 'not-allowed' : 'pointer', width: '100%', display: 'flex', alignItems: 'center', opacity: messages.length === 0 ? 0.5 : 1 }}
                              onMouseEnter={(e) => { if (messages.length > 0) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.07)'; }}
                              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                              disabled={messages.length === 0}
                              onClick={(e) => { e.stopPropagation(); setMenuOpen(false); handleDownloadTranscript(); }}
                            >
                              <Download className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                              Download transcript
                            </button>
                          )}
                          <button
                            className="w-full flex items-center text-left transition-colors"
                            style={{ color: '#e5e7eb', gap: '12px', padding: '12px 16px', fontSize: '13px', borderRadius: '8px', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', display: 'flex', alignItems: 'center' }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.07)'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                            onClick={(e) => { e.stopPropagation(); setMenuOpen(false); setIsFullscreen(!isFullscreen); }}
                          >
                            {isFullscreen
                              ? <Minimize2 className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                              : <Maximize2 className="h-4 w-4 flex-shrink-0" style={{ color: '#9ca3af', flexShrink: 0 }} />
                            }
                            {isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
              {!isDarkMinimal && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsFullscreen(!isFullscreen)}
                  title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                  className="text-gray-700 hover:text-gray-900"
                >
                  {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={handleCloseChat}
                className={isDarkMinimal ? "text-gray-400 hover:text-gray-200" : "text-gray-700 hover:text-gray-900"}
              >
                <X className="h-4 w-4" style={isDarkMinimal ? { color: '#9ca3af' } : undefined} />
              </Button>
            </div>
          </div>

          {/* Tabs for Chat and Tickets */}
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as "chat" | "tickets")} className="flex-1 flex flex-col min-h-0">
            {ticketsEnabled && (
              <TabsList className="w-full rounded-none border-b shrink-0">
                <TabsTrigger value="chat" className="flex-1">
                  <MessageCircle className="h-4 w-4 mr-2" />
                  Chat
                </TabsTrigger>
                <TabsTrigger value="tickets" className="flex-1 relative">
                  <Ticket className="h-4 w-4 mr-2" />
                  Tickets
                  {openTicketCount > 0 && (
                    <span 
                      className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full text-[10px] font-bold flex items-center justify-center text-white"
                      style={{ backgroundColor: primaryColor }}
                    >
                      {openTicketCount > 99 ? '99+' : openTicketCount}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            )}

            <TabsContent value="chat" className="flex-1 flex flex-col m-0 min-h-0 overflow-hidden" style={{ position: "relative" }}>
              {/* Inbox View */}
              {chatView === "inbox" ? (
                <div className="flex flex-col h-full">
                  {/* Inbox Header */}
                  <div className="flex items-center gap-2 p-3 border-b bg-gray-50">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setChatView("conversation")}
                      className="h-8 w-8"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <span className="font-medium text-gray-900">Conversations</span>
                  </div>
                  
                  <WidgetChatInbox
                    conversations={conversations}
                    primaryColor={primaryColor}
                    onConversationClick={handleConversationSwitch}
                    onNewChat={handleStartNewConversation}
                    onDeleteConversation={handleDeleteConversation}
                  />
                </div>
              ) : (
                <div className="flex flex-col flex-1 min-h-0">
                  {/* Conversation Header with Inbox Button - only when multi-chat enabled */}
                  {multiChatEnabled && (
                    <div
                      className="flex items-center justify-between px-3 py-2 flex-shrink-0"
                      style={{
                        backgroundColor: isDarkMinimal ? dm.headerBg : '#f9fafb',
                        borderBottom: isDarkMinimal ? `1px solid ${dm.border}` : '1px solid #e5e7eb',
                      }}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleShowInbox}
                        className="h-8 px-2"
                        style={{
                          color: isDarkMinimal ? '#ffffff' : '#374151',
                          display: 'inline-flex',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: '0.5rem',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Inbox className="h-4 w-4" style={{ flexShrink: 0, color: isDarkMinimal ? '#ffffff' : '#374151' }} />
                        <span style={{ fontSize: '0.875rem', lineHeight: 1, color: isDarkMinimal ? '#ffffff' : '#374151' }}>
                          All Chats {conversations.length > 0 ? `(${conversations.length})` : ''}
                        </span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={handleStartNewConversation}
                        className="h-8 w-8"
                        style={{ color: primaryColor, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        title="New conversation"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  )}

                  {/* Reopened conversation banner */}
                  {supportSessionReopened && !supportSessionResolved && conversationId && (
                    <div 
                      className="flex items-center justify-between px-3 py-2 border-b flex-shrink-0"
                      style={{ backgroundColor: "#fef3c7", borderColor: "#fcd34d" }}
                    >
                      <span className="text-sm text-amber-800">
                        🔄 This conversation has been reopened
                      </span>
                      <span className="text-xs text-amber-600">
                        An agent will assist you shortly
                      </span>
                    </div>
                  )}

                  {/* Resolved conversation banner */}
                  {supportSessionResolved && conversationId && (
                    <div 
                      className="flex items-center justify-between px-3 py-2 border-b flex-shrink-0"
                      style={{ backgroundColor: "#dcfce7", borderColor: "#86efac" }}
                    >
                      <span className="text-sm text-green-800">
                        ✅ This conversation has been resolved
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleStartNewConversation}
                        className="text-green-700 hover:text-green-900"
                      >
                        Start new chat
                      </Button>
                    </div>
                  )}

                  {/* Sticky Agent Activity Timer - only show if activity within last 2 days */}
                  {(() => {
                    const agentMessages = messages.filter(m => m.is_human_agent);
                    if (agentMessages.length === 0) return null;
                    const lastAgentMessage = agentMessages[agentMessages.length - 1];
                    if (!lastAgentMessage?.created_at) return null;
                    
                    // Hide if more than 2 days ago
                    const twoDaysAgo = Date.now() - (2 * 24 * 60 * 60 * 1000);
                    const lastActivityTime = new Date(lastAgentMessage.created_at).getTime();
                    if (lastActivityTime < twoDaysAgo) return null;
                    
                    return (
                      <div 
                        className="sticky top-0 z-20 text-center text-xs py-2 px-3 border-b shadow-sm flex-shrink-0"
                        style={{ backgroundColor: "#dbeafe", color: "#1e40af" }}
                      >
                        👤 Agent last active: {formatDistanceToNow(new Date(lastAgentMessage.created_at), { addSuffix: true })}
                      </div>
                    );
                  })()}
              
              {/* Messages */}
              <ScrollArea ref={scrollAreaRef} className="flex-1 p-4 relative" style={{ backgroundColor: isDarkMinimal ? dm.bg : "#ffffff", overflowAnchor: "none" } as React.CSSProperties}>
                {isDragging && (
                  <div 
                    className="absolute inset-0 z-50 flex items-center justify-center backdrop-blur-sm bg-white/80"
                    style={{ backgroundColor: `${primaryColor}15` }}
                  >
                    <div className="text-center">
                      <div className="mb-4 flex justify-center">
                        <Paperclip className="h-16 w-16" style={{ color: primaryColor }} />
                      </div>
                      <p className="text-lg font-semibold" style={{ color: primaryColor }}>
                        Drop your file here
                      </p>
                      <p className="text-sm text-gray-600 mt-2">
                        Maximum size: 20MB
                      </p>
                    </div>
                  </div>
                )}
                
                {messages.length === 0 ? (
                  <div data-zh={zh('empty')} className="flex flex-col h-full py-4 px-2" style={{ color: isDarkMinimal ? '#ffffff' : '#111827', minHeight: '100%' }}>
                    {/* Greeting as assistant chat bubble */}
                    <div className="flex justify-start mb-4">
                      <div
                        style={{
                          maxWidth: '85%',
                          padding: '0.75rem 1rem',
                          borderRadius: isDarkMinimal ? '1.25rem' : '1rem',
                          backgroundColor: isDarkMinimal ? 'rgba(255,255,255,0.1)' : '#f3f4f6',
                          color: isDarkMinimal ? '#ffffff' : '#111827',
                          fontSize: '0.875rem',
                          lineHeight: '1.6',
                        }}
                      >
                        <p style={{ fontWeight: 600, marginBottom: '0.25rem' }}>{welcomeMessage || "Welcome!"}</p>
                        <p style={{ fontSize: '0.8125rem', color: isDarkMinimal ? 'rgba(255,255,255,0.7)' : '#4b5563' }}>
                          {greeting || "How can we help you today?"}
                        </p>
                      </div>
                    </div>

                    {/* Spacer to push quick help to bottom */}
                    <div className="flex-1" />

                    {/* Quick Help Pills */}
                    <WidgetQuickHelp
                      primaryColor={primaryColor}
                      supportHours={supportHours}
                      tiles={humanHandoffEnabled === false && quickHelpTiles
                        ? quickHelpTiles.filter((t) => !/human|agent|live/i.test(`${t.id} ${t.label}`) || t.id === 'support-hours')
                        : quickHelpTiles}
                      isDarkMinimal={isDarkMinimal}
                      onTileClick={(prompt) => {
                        handleSend(prompt);
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {messages.map((msg, idx) => msg.failedTurn ? (
                      <div key={idx} className="flex justify-start" role="alert">
                        <div
                          className="max-w-[75%] px-4 py-2 text-sm"
                          style={{
                            borderRadius: isDarkMinimal ? '1rem' : '0.5rem',
                            backgroundColor: isDarkMinimal ? "#2a2d5a" : "#fef2f2",
                            color: isDarkMinimal ? "#e2e4f0" : "#991b1b",
                            border: isDarkMinimal ? "1px solid #3a3d6a" : "1px solid #fecaca",
                          }}
                        >
                          <div>{msg.content}</div>
                          <button
                            type="button"
                            onClick={() => handleSend(msg.failedTurn!.text, { clientMessageId: msg.failedTurn!.clientMessageId })}
                            disabled={isLoading}
                            className="mt-2 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                            style={{ backgroundColor: primaryColor }}
                          >
                            {failedStrings.retry}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div key={idx} data-zh={zh('msg')} data-zh-role={isAtlas ? msg.role : undefined} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"} ${msg.is_human_agent ? "gap-2" : ""}`}>
                        {/* Agent avatar - shown to the left of agent messages */}
                        {msg.is_human_agent ? (

                          <div className="flex-shrink-0 self-end mb-1">
                            {msg.agent_avatar_url ? (
                              <img 
                                src={msg.agent_avatar_url} 
                                alt={msg.agent_name || 'Agent'} 
                                className="h-8 w-8 rounded-full object-cover ring-2"
                                style={{ borderColor: primaryColor }}
                              />
                            ) : (
                              <div 
                                className="h-8 w-8 rounded-full flex items-center justify-center text-white text-xs font-semibold"
                                style={{ backgroundColor: primaryColor }}
                              >
                                {(msg.agent_name || 'A').charAt(0).toUpperCase()}
                              </div>
                            )}
                          </div>
                        ) : null}

                        <div
                          data-zh={zh('bubble')}
                          className={`max-w-[75%] px-4 py-2 ${msg.is_human_agent ? "ring-2" : ""} ${msg.role === "system" ? "text-sm italic" : ""}`}
                          style={{
                            borderRadius: isDarkMinimal ? '1rem' : '0.5rem',
                            ...(msg.role === "user"
                              ? { backgroundColor: primaryColor, color: "white" }
                              : msg.role === "system"
                              ? { backgroundColor: isDarkMinimal ? "#2a2d5a" : "#fef3c7", color: isDarkMinimal ? "#e2e4f0" : "#92400e", border: isDarkMinimal ? "1px solid #3a3d6a" : "1px solid #fbbf24" }
                              : msg.is_human_agent
                                ? { backgroundColor: isDarkMinimal ? "#1e2048" : "#dbeafe", color: isDarkMinimal ? dm.text : "#1f2937", borderColor: primaryColor }
                                : { backgroundColor: isDarkMinimal ? dm.msgBg : "#f3f4f6", color: isDarkMinimal ? dm.text : "#1f2937" })
                          }}
                        >
                          {msg.is_human_agent ? (
                            <div className="text-xs font-semibold mb-1" style={{ color: primaryColor }}>
                              {msg.agent_name || 'Support Agent'}
                            </div>
                          ) : null}

                          {!msg.is_human_agent && msg.role === "assistant" && (
                            <div className="text-xs font-semibold mb-1" style={{ color: isDarkMinimal ? dm.textMuted : '#6b7280' }}>{launcherEmoji || '🤖'} AI Assistant</div>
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
                                  className="flex items-center gap-2 p-2 rounded hover:bg-black/5 transition-colors"
                                  style={msg.role === "user" ? { backgroundColor: 'rgba(0,0,0,0.1)' } : { backgroundColor: 'rgba(0,0,0,0.05)' }}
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
                          <div
                            style={{
                              fontSize: "0.875rem",
                              lineHeight: "1.6",
                              color: msg.role === "user" ? "white" : (isDarkMinimal ? dm.text : "#1f2937"),
                            }}
                          >
                            {msg.role !== "system" ? (
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  a: ({ node, href, children, ...props }) => (
                                    <a
                                      href={href || '#'}
                                      target="_self"
                                      style={{
                                        color: msg.role === "user" ? "rgba(255,255,255,0.9)" : (isDarkMinimal ? '#93b4ff' : '#2563eb'),
                                        textDecoration: "underline",
                                        cursor: "pointer",
                                        wordBreak: "break-word",
                                        overflowWrap: "break-word",
                                      }}
                                    >
                                      {children}
                                    </a>
                                  ),
                                  img: ({ node, src, alt }) => {
                                    // Skip images that have already failed twice
                                    if (src && failedImagesRef.current.has(src)) {
                                      return null;
                                    }
                                    return (
                                      <span
                                        style={{
                                          display: "block",
                                          minHeight: "80px",
                                          contain: "layout",
                                        }}
                                      >
                                        <img
                                          src={src}
                                          alt={alt || ''}
                                          loading="lazy"
                                          style={{
                                            maxWidth: "100%",
                                            height: "auto",
                                            objectFit: "contain",
                                            borderRadius: "8px",
                                            margin: "6px 0",
                                            display: "block",
                                          }}
                                          onError={(e) => {
                                            const img = e.target as HTMLImageElement;
                                            const url = img.src;
                                            const count = (failedImageAttemptsRef.current.get(url) || 0) + 1;
                                            failedImageAttemptsRef.current.set(url, count);
                                            if (count >= 2) {
                                              // Permanently mark as failed — stop all future attempts
                                              failedImagesRef.current.add(url);
                                              img.removeAttribute('src');
                                            }
                                            const span = img.parentElement;
                                            if (span) span.style.display = 'none';
                                          }}
                                        />
                                      </span>
                                    );
                                  },
                                  p: ({ children }) => (
                                    <p style={{ margin: "0.25rem 0" }}>{children}</p>
                                  ),
                                  ul: ({ children }) => (
                                    <ul style={{ paddingLeft: "1.25rem", margin: "0.25rem 0", listStyleType: "disc" }}>{children}</ul>
                                  ),
                                  ol: ({ children }) => (
                                    <ol style={{ paddingLeft: "1.25rem", margin: "0.25rem 0", listStyleType: "decimal" }}>{children}</ol>
                                  ),
                                  li: ({ children }) => (
                                    <li style={{ margin: "0.15rem 0" }}>{children}</li>
                                  ),
                                  strong: ({ children }) => (
                                    <strong style={{ fontWeight: 700, color: "inherit" }}>{children}</strong>
                                  ),
                                  h1: ({ children }) => <h1 style={{ fontSize: "1rem", fontWeight: 700, margin: "0.5rem 0 0.25rem" }}>{children}</h1>,
                                  h2: ({ children }) => <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, margin: "0.5rem 0 0.25rem" }}>{children}</h2>,
                                  h3: ({ children }) => <h3 style={{ fontSize: "0.875rem", fontWeight: 700, margin: "0.5rem 0 0.25rem" }}>{children}</h3>,
                                  code: ({ children }) => (
                                    <code style={{ fontSize: "0.75rem", backgroundColor: isDarkMinimal ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.07)", borderRadius: "3px", padding: "0.1em 0.3em" }}>{children}</code>
                                  ),
                                }}
                              >
                                {normalizeMessageContent(msg.content)}
                              </ReactMarkdown>
                            ) : (
                              <span>{normalizeMessageContent(msg.content)}</span>
                            )}
                          </div>
                          {msg.role === "user" && Boolean(msg.read_by_agent) ? (
                            <div className="text-xs text-right mt-1 flex items-center justify-end gap-1" style={{ color: primaryColor, opacity: 0.7 }}>
                              <span className="text-[10px]">Read</span>
                              <Eye className="h-3 w-3" />
                            </div>
                          ) : null}

                        </div>
                      </div>
                    ))}
                    {isAgentTyping && (
                      <div className="flex justify-start">
                        <div className="rounded-lg px-4 py-2 flex items-center gap-2" style={{ backgroundColor: "#dbeafe", color: "#1f2937", borderColor: primaryColor }}>
                          <div className="text-xs font-semibold">👤 Support Agent</div>
                          <div className="flex gap-1">
                            <span className="inline-block w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                            <span className="inline-block w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                            <span className="inline-block w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                          </div>
                        </div>
                      </div>
                    )}
                    {isLoading && shouldShowAiThinking && (
                      <SimpleTypingIndicator 
                        primaryColor={primaryColor}
                        isDarkMinimal={isDarkMinimal}
                      />
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </ScrollArea>

              {/* Scroll to bottom button with new message/typing indicator */}
              {(showScrollButton || (isLoading && shouldShowAiThinking && !isNearBottom)) && (
                <div style={{ position: "absolute", bottom: "6rem", right: "1rem", zIndex: 10 }}>
                  <button
                    onClick={() => {
                      const viewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]');
                      if (viewport) {
                        viewport.scrollTop = viewport.scrollHeight;
                      }
                      setHasNewMessages(false);
                      setLastSeenMessageCount(messages.length);
                    }}
                    className="rounded-full shadow-lg transition-all hover:scale-110 relative flex items-center justify-center"
                    style={{ backgroundColor: primaryColor, width: 40, height: 40, border: 'none', cursor: 'pointer' }}
                  >
                    <ArrowRight className="h-5 w-5 rotate-90 text-white" />
                    {/* Show typing indicator when AI is responding and user is scrolled up */}
                    {isLoading && shouldShowAiThinking && !isNearBottom ? (
                      <span className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-white shadow-md border border-gray-200">
                        <span className="flex gap-0.5">
                          <span className="inline-block w-1.5 h-1.5 rounded-full animate-bounce" style={{ backgroundColor: primaryColor, animationDelay: '0ms' }}></span>
                          <span className="inline-block w-1.5 h-1.5 rounded-full animate-bounce" style={{ backgroundColor: primaryColor, animationDelay: '150ms' }}></span>
                          <span className="inline-block w-1.5 h-1.5 rounded-full animate-bounce" style={{ backgroundColor: primaryColor, animationDelay: '300ms' }}></span>
                        </span>
                      </span>
                    ) : hasNewMessages ? (
                      <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white animate-pulse">
                        !
                      </span>
                    ) : null}
                  </button>
                </div>
              )}

              {/* Upload Progress Indicators */}
              {uploadProgress.size > 0 && (
                <div className="p-3 border-t space-y-2 flex-shrink-0" style={{ backgroundColor: "#fafafa" }}>
                  {Array.from(uploadProgress.entries()).map(([fileId, fileData]) => (
                    <div key={fileId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-gray-700 truncate flex-1 mr-2">{fileData.name}</span>
                        <span className="text-gray-500">{fileData.progress}%</span>
                      </div>
                      <Progress value={fileData.progress} className="h-1" />
                    </div>
                  ))}
                </div>
              )}

              {/* Input */}
              <div 
                data-zh={zh('composer')}
                className="p-4 flex-shrink-0" 
                style={{ 
                  backgroundColor: isDarkMinimal ? dm.bg : "#fafafa",
                  borderTop: isDarkMinimal ? 'none' : '1px solid #e5e7eb',
                  paddingBottom: isFullscreen ? "calc(1rem + env(safe-area-inset-bottom, 0px))" : "1rem",
                  borderRadius: isDarkMinimal ? '0 0 1.25rem 1.25rem' : undefined,
                }}
              >
                {humanHandoffEnabled === false && messages.length > 0 && (
                  <div className="mb-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => handleSend(supportMsgStrings.prompt)}
                      disabled={isLoading}
                      className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium disabled:opacity-50"
                      style={{ border: `1px solid ${primaryColor}`, color: isDarkMinimal ? dm.text : primaryColor, backgroundColor: 'transparent' }}
                    >
                      <Ticket className="h-3 w-3" />
                      {supportMsgStrings.label}
                    </button>
                  </div>
                )}
                <div className="flex gap-2 items-center" style={{ minHeight: 40 }}>
                  <input
                    type="file"
                    ref={fileInputRef}
                    multiple
                    onChange={(e) => {
                      const files = e.target.files;
                      if (files && files.length > 0) {
                        handleMultipleFiles(files);
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                    accept="image/*,.pdf,.doc,.docx,.txt"
                  />
                  {!isDarkMinimal && (
                    <Button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploadingFile || !conversationId}
                      size="icon"
                      variant="outline"
                      title="Upload files (multiple allowed)"
                      style={{ borderColor: primaryColor, color: uploadingFile ? '#9ca3af' : primaryColor }}
                    >
                      <Paperclip className="h-4 w-4" />
                    </Button>
                  )}
                  {/* Composer: input with embedded mic + send icons on right edge */}
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <Input
                      ref={textInputRef}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyPress={handleKeyPress}
                      onFocus={() => { isInputFocusedRef.current = true; }}
                      onBlur={() => { isInputFocusedRef.current = false; }}
                      placeholder={uploadingFile ? (uiStrings?.inputUploading ?? "Uploading...") : isListening ? (uiStrings?.inputListening ?? "Listening...") : (uiStrings?.inputPlaceholder ?? "Type your message...")}
                      disabled={uploadingFile}
                      style={{
                        width: '100%',
                        backgroundColor: isDarkMinimal ? dm.inputBg : "#ffffff",
                        borderColor: isDarkMinimal ? dm.inputBorder : undefined,
                        color: isDarkMinimal ? dm.text : undefined,
                        borderRadius: isDarkMinimal ? '1.5rem' : '1.5rem',
                        paddingLeft: '1rem',
                        paddingRight: speechSupported ? '5.25rem' : '3.25rem',
                        lineHeight: '1.25rem',
                      }}
                      className={isDarkMinimal ? "placeholder:text-gray-400" : "text-gray-900 placeholder:text-gray-500"}
                    />
                    {/* Inline mic + send icons absolutely positioned on the right edge */}
                    <div
                      style={{
                        position: 'absolute',
                        right: '0.375rem',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                      }}
                    >
                      {speechSupported && (
                        <button
                          type="button"
                          onClick={toggleListening}
                          title={isListening ? "Stop listening" : "Voice input"}
                          style={{
                            width: '2rem',
                            height: '2rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '9999px',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: isListening ? '#ef4444' : (isDarkMinimal ? dm.text : '#6b7280'),
                            padding: 0,
                          }}
                        >
                          {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSend()}
                        disabled={!input.trim() || isLoading || uploadingFile}
                        data-zh={zh('send')}
                        title="Send message"
                        style={{
                          width: '2rem',
                          height: '2rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '9999px',
                          backgroundColor: primaryColor,
                          color: '#ffffff',
                          border: 'none',
                          cursor: (!input.trim() || isLoading || uploadingFile) ? 'not-allowed' : 'pointer',
                          opacity: (!input.trim() || isLoading || uploadingFile) ? 0.5 : 1,
                          padding: 0,
                          flexShrink: 0,
                        }}
                      >
                        <SendHorizontal className="h-4 w-4" style={{ color: '#ffffff' }} />
                      </button>
                    </div>
                  </div>
                </div>
                
                {/* Powered by badge for free plan users or dark-minimal variant */}
                {!whiteLabel && (effectivePlanFeatures.plan_type === "free" || isDarkMinimal) && (
                  <div className="mt-2 flex justify-center" data-zh={zh('powered')} style={{ paddingTop: 4, paddingBottom: 4 }}>
                    <a 
                      href="https://zerohassle.ai" 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-xs text-gray-400 hover:text-gray-600 transition-colors"
                    >
                      <span style={{ fontSize: '11px' }}>Powered by</span>
                      <svg 
                        width="130" 
                        height="22" 
                        viewBox="0 0 520 80" 
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <defs>
                          <linearGradient id="zhGradientBadge" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#1E3A8A"/>
                            <stop offset="100%" stopColor="#22C55E"/>
                          </linearGradient>
                        </defs>
                        <g transform="translate(10,10)">
                          <circle cx="30" cy="30" r="26" fill="none" stroke="url(#zhGradientBadge)" strokeWidth="5"/>
                          <path d="M10 34 v8 a4 4 0 0 0 4 4 h4" stroke="#22C55E" strokeWidth="4" fill="none"/>
                          <path d="M50 34 v8 a4 4 0 0 1 -4 4 h-4" stroke="#1E3A8A" strokeWidth="4" fill="none"/>
                          <circle cx="22" cy="28" r="3" fill="#1E3A8A"/>
                          <circle cx="38" cy="28" r="3" fill="#22C55E"/>
                          <path d="M22 38 q8 6 16 0" stroke="#64748B" strokeWidth="3" fill="none" strokeLinecap="round"/>
                        </g>
                        <text x="90" y="52" fontSize="36" fontFamily="Inter, system-ui, -apple-system, sans-serif" fontWeight="600">
                          <tspan fill="#1E3A8A">zero</tspan>
                          <tspan fill="#6B7280">hassle</tspan>
                          <tspan fill="#22C55E">.ai</tspan>
                        </text>
                      </svg>
                    </a>
                  </div>
                )}
              </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="tickets" className="flex-1 m-0 overflow-hidden">
              <ScrollArea className="h-full">
                <SupportTicketsList 
                  conversationId={conversationId || undefined}
                  widgetId={widgetId || undefined}
                  isActive={activeTab === "tickets"}
                  onTicketCountChange={setOpenTicketCount}
                />
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </>
  );
};
