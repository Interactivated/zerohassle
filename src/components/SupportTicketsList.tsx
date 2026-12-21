import { useEffect, useState, useCallback, useRef } from "react";
import { getErrorMessage } from "@/lib/errors";
import { getSupabaseClient, invokeWithSession } from "@/utils/widgetSupabaseClient";
import { getVisitorSessionId } from "@/utils/visitorSession";
import { getStoredTickets, storeTickets, getVerifiedEmail, updateStoredTickets, clearStoredTickets } from "@/utils/ticketStorage";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Ticket, Clock, CheckCircle, XCircle, Plus, Mail, ArrowLeft, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { TicketDetailWidget } from "./TicketDetailWidget";
import { TicketCreationForm } from "./TicketCreationForm";
import { useToast } from "@/components/ui/use-toast";
import { SwipeableItem } from "@/components/widget/SwipeableItem";

interface SupportTicket {
  id: string;
  ticket_number: string;
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  notes: string | null;
}

interface SupportTicketsListProps {
  conversationId?: string;
  widgetId?: string;
  widgetIds?: string[]; // For authenticated users - filter to accessible widgets
  visitorEmail?: string;
  isActive?: boolean;
  onTicketCountChange?: (count: number) => void;
}

const statusConfig = {
  open: { label: 'Open', icon: Clock, color: 'bg-blue-500' },
  in_progress: { label: 'In Progress', icon: Clock, color: 'bg-yellow-500' },
  resolved: { label: 'Resolved', icon: CheckCircle, color: 'bg-green-500' },
  closed: { label: 'Closed', icon: XCircle, color: 'bg-gray-500' }
};

const priorityConfig = {
  low: { label: 'Low', color: 'text-gray-500' },
  medium: { label: 'Medium', color: 'text-blue-500' },
  high: { label: 'High', color: 'text-orange-500' },
  urgent: { label: 'Urgent', color: 'text-red-500' }
};

export const SupportTicketsList = ({ conversationId, widgetId, widgetIds, visitorEmail, isActive, onTicketCountChange }: SupportTicketsListProps) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const { toast } = useToast();
  
  // Email lookup state
  const [showEmailLookup, setShowEmailLookup] = useState(false);
  const [lookupEmail, setLookupEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState("");
  const [emailTickets, setEmailTickets] = useState<SupportTicket[] | null>(null);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [restoredFromStorage, setRestoredFromStorage] = useState(false);

  // Track if we have verified tickets to prevent overwriting
  // Use ref in addition to state to handle synchronous checks during initial mount
  const [hasVerifiedTickets, setHasVerifiedTickets] = useState(() => {
    // Initialize from localStorage synchronously to prevent race conditions
    if (widgetId) {
      const storedData = getStoredTickets<SupportTicket>(widgetId);
      return !!(storedData && storedData.tickets.length > 0);
    }
    return false;
  });
  const hasVerifiedTicketsRef = useRef(hasVerifiedTickets);

  // Keep ref in sync with state
  useEffect(() => {
    hasVerifiedTicketsRef.current = hasVerifiedTickets;
  }, [hasVerifiedTickets]);

  // Check for stored tickets (from localStorage or chat-based OTP verification)
  const checkStoredTickets = useCallback((showToast = false) => {
    if (!widgetId) return false;
    
    const storedData = getStoredTickets<SupportTicket>(widgetId);
    if (storedData && storedData.tickets.length > 0) {
      console.log('[SupportTicketsList] Restored', storedData.tickets.length, 'tickets from storage');
      setTickets(storedData.tickets);
      setVerifiedEmail(storedData.email);
      setHasVerifiedTickets(true);
      hasVerifiedTicketsRef.current = true; // Update ref immediately for synchronous checks
      setLoading(false);
      
      if (showToast && !restoredFromStorage) {
        toast({
          title: "Tickets restored",
          description: `${storedData.tickets.length} ticket${storedData.tickets.length > 1 ? 's' : ''} loaded for ${storedData.email}`,
        });
        setRestoredFromStorage(true);
      }
      return true;
    }
    return false;
  }, [widgetId, restoredFromStorage, toast]);

  // Re-check stored tickets when tab becomes active (handles chat-based OTP verification)
  useEffect(() => {
    if (isActive && widgetId && !hasVerifiedTickets) {
      const hasTickets = checkStoredTickets(true);
      if (!hasTickets) {
        setLoading(false);
      }
    }
  }, [isActive, widgetId, checkStoredTickets, hasVerifiedTickets]);

  // Report open ticket count to parent
  useEffect(() => {
    if (onTicketCountChange) {
      const openCount = tickets.filter(t => t.status === 'open' || t.status === 'in_progress').length;
      onTicketCountChange(openCount);
    }
  }, [tickets, onTicketCountChange]);

  useEffect(() => {
    // First, try to restore tickets from localStorage
    const hasStoredTickets = checkStoredTickets(true);
    
    if (!hasStoredTickets) {
      fetchTickets(false);
    } else {
      // Still fetch fresh data in background
      fetchTickets(true);
    }
    
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    // Set up realtime subscription - filter by widgetId for better ticket visibility
    const channel = supabase
      .channel('support-tickets-widget')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_tickets',
          filter: widgetId ? `widget_id=eq.${widgetId}` : undefined
        },
        () => {
          fetchTickets(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, widgetId, visitorEmail]);

  const fetchTickets = async (isBackground = false) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      console.error('Supabase client not initialized');
      if (!isBackground) setLoading(false);
      return;
    }

    try {
      // Get visitor session ID for anonymous ticket tracking
      const visitorSessionId = getVisitorSessionId();
      
      // Also include verified email if we have one stored
      const storedEmail = widgetId ? getVerifiedEmail(widgetId) : null;
      const emailToUse = visitorEmail || storedEmail;
      
      // Use invokeWithSession for secure function calls with session validation
      // For authenticated users, pass widgetIds to filter to accessible widgets
      const { data, error } = await invokeWithSession('get-support-tickets', {
        body: { 
          conversationId, 
          widgetId, 
          widgetIds, // Pass accessible widget IDs for authenticated filtering
          visitorEmail: emailToUse, 
          visitorSessionId 
        }
      });

      if (error) throw error;
      
      const fetchedTickets = data?.tickets || [];
      
      // Only update tickets if we got results OR we don't have verified tickets
      // Use ref for synchronous check to avoid race conditions
      if (fetchedTickets.length > 0 || !hasVerifiedTicketsRef.current) {
        setTickets(fetchedTickets);
        
        // Update storage if we have verified email
        if (widgetId && emailToUse && fetchedTickets.length > 0) {
          updateStoredTickets(widgetId, fetchedTickets);
          setHasVerifiedTickets(true);
          hasVerifiedTicketsRef.current = true;
        }
      } else {
        console.log('[SupportTicketsList] Skipping empty fetch - already have verified tickets');
      }
    } catch (error) {
      console.error('Error fetching tickets:', error);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    if (!lookupEmail.trim()) return;
    
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setOtpLoading(true);
    setOtpError("");

    try {
      const { data, error } = await supabase.functions.invoke('send-ticket-otp', {
        body: { email: lookupEmail.trim().toLowerCase(), widgetId }
      });

      if (error) throw error;
      setOtpSent(true);
    } catch (error) {
      console.error('Error sending OTP:', error);
      setOtpError(getErrorMessage(error, 'Failed to send verification code'));
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otp.trim()) return;
    
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setOtpLoading(true);
    setOtpError("");

    try {
      const email = lookupEmail.trim().toLowerCase();
      const { data, error } = await supabase.functions.invoke('verify-ticket-otp', {
        body: { email, otp: otp.trim(), widgetId }
      });

      if (error) throw error;
      
      if (data?.error) {
        setOtpError(data.error);
        return;
      }

      const verifiedTickets = data?.tickets || [];
      setEmailTickets(verifiedTickets);
      setVerifiedEmail(email);
      setHasVerifiedTickets(true);
      hasVerifiedTicketsRef.current = true;
      
      // Store tickets persistently so they survive refresh
      if (widgetId) {
        storeTickets(widgetId, verifiedTickets, email);
      }
      
      // Also update main tickets list
      setTickets(verifiedTickets);
    } catch (error) {
      console.error('Error verifying OTP:', error);
      setOtpError(getErrorMessage(error, 'Invalid or expired code'));
    } finally {
      setOtpLoading(false);
    }
  };

  const resetEmailLookup = () => {
    setShowEmailLookup(false);
    setLookupEmail("");
    setOtpSent(false);
    setOtp("");
    setOtpError("");
    setEmailTickets(null);
  };

  const handleSwitchEmail = () => {
    // Clear stored tickets and start fresh email lookup
    if (widgetId) {
      clearStoredTickets(widgetId);
    }
    setTickets([]);
    setVerifiedEmail(null);
    setEmailTickets(null);
    setRestoredFromStorage(false);
    setHasVerifiedTickets(false);
    hasVerifiedTicketsRef.current = false;
    setShowEmailLookup(true);
  };

  const handleClearAllTickets = () => {
    if (widgetId) {
      clearStoredTickets(widgetId);
    }
    setTickets([]);
    setVerifiedEmail(null);
    setEmailTickets(null);
    setRestoredFromStorage(false);
    setHasVerifiedTickets(false);
    hasVerifiedTicketsRef.current = false;
    toast({
      title: "Tickets cleared",
      description: "Your ticket history has been cleared from this device",
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-3 bg-white h-full">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  // Show create form
  if (showCreateForm) {
    return (
      <TicketCreationForm
        conversationId={conversationId}
        widgetId={widgetId}
        visitorSessionId={getVisitorSessionId()}
        onBack={() => setShowCreateForm(false)}
        onSuccess={() => fetchTickets()}
      />
    );
  }

  // Show ticket detail
  if (selectedTicketId) {
    return (
      <TicketDetailWidget 
        ticketId={selectedTicketId} 
        onBack={() => {
          setSelectedTicketId(null);
          // Refresh if we came from email lookup
          if (emailTickets !== null) {
            handleVerifyOtp();
          }
        }}
      />
    );
  }

  // Show email lookup flow
  if (showEmailLookup) {
    // Show tickets found via email
    if (emailTickets !== null) {
      return (
        <div className="space-y-2 p-2 bg-white h-full">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={resetEmailLookup}
            className="gap-2 text-gray-600 hover:text-gray-900 mb-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          
          <div className="text-sm text-gray-600 mb-3 px-1">
            Tickets for <span className="font-medium">{lookupEmail}</span>
          </div>

          {emailTickets.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <Ticket className="h-10 w-10 text-gray-400 mb-3" />
              <p className="text-gray-600 text-sm">No tickets found for this email</p>
            </div>
          ) : (
            emailTickets.map((ticket) => {
              const StatusIcon = statusConfig[ticket.status].icon;
              
              return (
                <Card 
                  key={ticket.id} 
                  className="p-3 hover:shadow-md transition-shadow cursor-pointer bg-white border-gray-200"
                  onClick={() => setSelectedTicketId(ticket.id)}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono border-gray-300 text-gray-700 bg-white">
                        {ticket.ticket_number}
                      </Badge>
                      <Badge 
                        variant="secondary" 
                        className={`${priorityConfig[ticket.priority].color} bg-gray-100`}
                      >
                        {priorityConfig[ticket.priority].label}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusIcon className={`h-4 w-4 ${statusConfig[ticket.status].color.replace('bg-', 'text-')}`} />
                      <span className="text-sm text-gray-500">
                        {statusConfig[ticket.status].label}
                      </span>
                    </div>
                  </div>

                  <h3 className="font-semibold mb-2 text-gray-900">{ticket.subject}</h3>
                  <p className="text-sm text-gray-600 mb-3 line-clamp-2">
                    {ticket.description}
                  </p>

                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>Created {format(new Date(ticket.created_at), 'MMM d, yyyy')}</span>
                    {ticket.resolved_at && (
                      <span>Resolved {format(new Date(ticket.resolved_at), 'MMM d, yyyy')}</span>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      );
    }

    // Show OTP verification form
    if (otpSent) {
      return (
        <div className="p-4 bg-white h-full">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={() => setOtpSent(false)}
            className="gap-2 text-gray-600 hover:text-gray-900 mb-4"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>

          <div className="text-center mb-6">
            <Mail className="h-12 w-12 text-blue-500 mx-auto mb-3" />
            <h3 className="font-semibold text-gray-900 mb-1">Check your email</h3>
            <p className="text-sm text-gray-600">
              We sent a 6-digit code to<br />
              <span className="font-medium">{lookupEmail}</span>
            </p>
          </div>

          <div className="space-y-3">
            <Input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              placeholder="Enter 6-digit code"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              className="text-center text-lg tracking-widest bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
            />

            {otpError && (
              <p className="text-sm text-red-500 text-center">{otpError}</p>
            )}

            <Button 
              onClick={handleVerifyOtp}
              disabled={otp.length !== 6 || otpLoading}
              className="w-full"
            >
              {otpLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Verifying...
                </>
              ) : (
                'Verify Code'
              )}
            </Button>

            <Button 
              variant="ghost" 
              onClick={handleSendOtp}
              disabled={otpLoading}
              className="w-full text-sm"
            >
              Resend code
            </Button>
          </div>
        </div>
      );
    }

    // Show email input form
    return (
      <div className="p-4 bg-white h-full">
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={resetEmailLookup}
          className="gap-2 text-gray-600 hover:text-gray-900 mb-4"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>

        <div className="text-center mb-6">
          <Mail className="h-12 w-12 text-blue-500 mx-auto mb-3" />
          <h3 className="font-semibold text-gray-900 mb-1">Find your tickets</h3>
          <p className="text-sm text-gray-600">
            Enter your email address to access tickets from any device
          </p>
        </div>

        <div className="space-y-3">
          <Input
            type="email"
            placeholder="your@email.com"
            value={lookupEmail}
            onChange={(e) => setLookupEmail(e.target.value)}
            className="bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
          />

          {otpError && (
            <p className="text-sm text-red-500 text-center">{otpError}</p>
          )}

          <Button 
            onClick={handleSendOtp}
            disabled={!lookupEmail.trim() || otpLoading}
            className="w-full"
          >
            {otpLoading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Sending...
              </>
            ) : (
              'Send Verification Code'
            )}
          </Button>
        </div>

        <p className="text-xs text-gray-500 text-center mt-4">
          A verification code will be sent to your email for security
        </p>
      </div>
    );
  }

  // Empty state with create button
  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-center p-4 bg-white h-full">
        <Ticket className="h-10 w-10 text-gray-400 mb-3" />
        <p className="text-gray-600 text-sm">No support tickets yet</p>
        <p className="text-xs text-gray-500 mt-1 mb-4">
          Create a ticket to track your issue
        </p>
        <div className="space-y-2 w-full max-w-xs">
          <Button onClick={() => setShowCreateForm(true)} className="w-full gap-2">
            <Plus className="h-4 w-4" />
            Create Ticket
          </Button>
          <Button 
            variant="outline" 
            onClick={() => setShowEmailLookup(true)} 
            className="w-full gap-2 bg-white border-gray-300 text-gray-700 hover:bg-gray-100"
          >
            <Mail className="h-4 w-4" />
            Find tickets by email
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 p-2 bg-white h-full">
      {/* Verified email header with switch option */}
      {verifiedEmail && (
        <div className="flex items-center justify-between text-xs text-gray-500 px-1 mb-1">
          <span>Tickets for <span className="font-medium text-gray-700">{verifiedEmail}</span></span>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSwitchEmail}
              className="h-6 px-2 text-xs gap-1 text-gray-500 hover:text-gray-700"
            >
              <RefreshCw className="h-3 w-3" />
              Switch
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearAllTickets}
              className="h-6 px-2 text-xs gap-1 text-red-500 hover:text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </Button>
          </div>
        </div>
      )}
      
      {/* Create ticket button */}
      <div className="flex gap-2 mb-2">
        <Button 
          onClick={() => setShowCreateForm(true)} 
          variant="outline" 
          className="flex-1 gap-2 bg-gray-900 border-gray-900 text-white hover:bg-white hover:text-gray-900 hover:border-gray-300"
        >
          <Plus className="h-4 w-4" />
          New Ticket
        </Button>
        <Button 
          onClick={() => setShowEmailLookup(true)} 
          variant="outline" 
          className="gap-2 bg-white border-gray-300 text-gray-700 hover:bg-gray-100"
          title="Find tickets by email"
        >
          <Mail className="h-4 w-4" />
        </Button>
      </div>
      {tickets.map((ticket) => {
        const StatusIcon = statusConfig[ticket.status].icon;
        
        return (
          <SwipeableItem
            key={ticket.id}
            onDelete={() => {
              // Remove ticket from local state and storage
              const updatedTickets = tickets.filter(t => t.id !== ticket.id);
              setTickets(updatedTickets);
              if (widgetId && verifiedEmail) {
                updateStoredTickets(widgetId, updatedTickets);
              }
              toast({
                title: "Ticket removed",
                description: "Ticket has been removed from your history",
              });
            }}
          >
            <Card 
              className="p-3 hover:shadow-md transition-shadow cursor-pointer bg-white border-gray-200"
              onClick={() => setSelectedTicketId(ticket.id)}
            >
              <div className="flex items-start justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-mono border-gray-300 text-gray-700 bg-white">
                    {ticket.ticket_number}
                  </Badge>
                  <Badge 
                    variant="secondary" 
                    className={`${priorityConfig[ticket.priority].color} bg-gray-100`}
                  >
                    {priorityConfig[ticket.priority].label}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <StatusIcon className={`h-4 w-4 ${statusConfig[ticket.status].color.replace('bg-', 'text-')}`} />
                  <span className="text-sm text-gray-500">
                    {statusConfig[ticket.status].label}
                  </span>
                </div>
              </div>

              <h3 className="font-semibold mb-2 text-gray-900">{ticket.subject}</h3>
              <p className="text-sm text-gray-600 mb-3 line-clamp-2">
                {ticket.description}
              </p>

              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>Created {format(new Date(ticket.created_at), 'MMM d, yyyy')}</span>
                {ticket.resolved_at && (
                  <span>Resolved {format(new Date(ticket.resolved_at), 'MMM d, yyyy')}</span>
                )}
              </div>

              {ticket.notes && (
                <div className="mt-3 p-2 bg-gray-100 rounded-md">
                  <p className="text-xs font-semibold mb-1 text-gray-700">Agent Notes:</p>
                  <p className="text-xs text-gray-600">{ticket.notes}</p>
                </div>
              )}
            </Card>
          </SwipeableItem>
        );
      })}
    </div>
  );
};
