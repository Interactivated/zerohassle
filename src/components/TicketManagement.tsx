import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Ticket, Clock, CheckCircle, XCircle, AlertCircle, Search, X, UserCheck } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";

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
  visitor_email: string | null;
  conversation_id: string | null;
  assigned_agent_id: string | null;
  assigned_agent_name: string | null;
}

interface TicketManagementProps {
  widgetId?: string;
  conversationId?: string;
  onTicketSelect?: (ticketId: string) => void;
  selectedTicketId?: string | null;
}

const statusConfig = {
  open: { label: 'New', icon: Clock, color: 'bg-blue-500' },
  in_progress: { label: 'Pending Client', icon: Clock, color: 'bg-yellow-500' },
  resolved: { label: 'Resolved', icon: CheckCircle, color: 'bg-green-500' },
  closed: { label: 'Closed', icon: XCircle, color: 'bg-gray-500' }
};

const filterStatusOptions = [
  { value: 'all', label: 'All Statuses' },
  { value: 'open', label: 'New' },
  { value: 'in_progress', label: 'Pending Client' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const priorityConfig = {
  low: { label: 'Low', color: 'text-gray-500' },
  medium: { label: 'Medium', color: 'text-blue-500' },
  high: { label: 'High', color: 'text-orange-500' },
  urgent: { label: 'Urgent', color: 'text-red-500' }
};

export const TicketManagement = ({ widgetId, conversationId, onTicketSelect, selectedTicketId }: TicketManagementProps) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedTicket, setExpandedTicket] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [userFilter, setUserFilter] = useState<string>('');
  const [showUserSuggestions, setShowUserSuggestions] = useState(false);
  const { toast } = useToast();

  // Get unique emails from tickets for auto-suggest
  const uniqueEmails = useMemo(() => {
    const emails = tickets
      .map(t => t.visitor_email)
      .filter((email): email is string => !!email);
    return [...new Set(emails)];
  }, [tickets]);

  // Filter suggestions based on input
  const filteredSuggestions = useMemo(() => {
    if (!userFilter.trim()) return [];
    const lowerFilter = userFilter.toLowerCase();
    return uniqueEmails.filter(email => 
      email.toLowerCase().includes(lowerFilter)
    ).slice(0, 5);
  }, [userFilter, uniqueEmails]);

  // Filter tickets based on selected filters
  const filteredTickets = useMemo(() => {
    return tickets.filter(ticket => {
      const matchesStatus = statusFilter === 'all' || ticket.status === statusFilter;
      const matchesUser = !userFilter.trim() || 
        (ticket.visitor_email?.toLowerCase().includes(userFilter.toLowerCase()));
      return matchesStatus && matchesUser;
    });
  }, [tickets, statusFilter, userFilter]);

  useEffect(() => {
    fetchTickets();
    
    // Set up realtime subscription
    const channel = supabase
      .channel('ticket-updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_tickets',
          filter: widgetId ? `widget_id=eq.${widgetId}` : undefined
        },
        () => {
          fetchTickets();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [widgetId, conversationId]);

  const fetchTickets = async () => {
    try {
      const params: { conversationId?: string; widgetId?: string } = {};
      if (conversationId) params.conversationId = conversationId;
      if (widgetId) params.widgetId = widgetId;

      const { data, error } = await supabase.functions.invoke('get-support-tickets', {
        body: params
      });

      if (error) throw error;
      setTickets(data.tickets || []);
    } catch (error) {
      console.error('Error fetching tickets:', error);
      toast({
        title: "Error",
        description: "Failed to load tickets",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const updateTicket = async (ticketId: string, updates: Partial<SupportTicket>) => {
    try {
      // The supabase client automatically includes the auth token from the current session
      // Check if user is logged in first
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      
      if (userError || !user) {
        console.error('No valid user found:', userError);
        toast({
          title: "Error",
          description: "Please log in again to update tickets",
          variant: "destructive"
        });
        return;
      }
      
      console.log('[TicketManagement] Updating ticket:', ticketId, 'User:', user.id);
      
      const { data, error } = await supabase.functions.invoke('update-support-ticket', {
        body: { ticketId, ...updates }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Ticket updated successfully"
      });
      
      fetchTickets();
    } catch (error) {
      console.error('Error updating ticket:', error);
      toast({
        title: "Error",
        description: "Failed to update ticket",
        variant: "destructive"
      });
    }
  };

  const saveNotes = async (ticketId: string) => {
    await updateTicket(ticketId, { notes: notes[ticketId] });
    setExpandedTicket(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <Ticket className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">No support tickets</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {filterStatusOptions.map(opt => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative flex-1 min-w-[200px] max-w-[300px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by email..."
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value);
              setShowUserSuggestions(true);
            }}
            onFocus={() => setShowUserSuggestions(true)}
            onBlur={() => setTimeout(() => setShowUserSuggestions(false), 150)}
            className="pl-9 pr-8"
          />
          {userFilter && (
            <button
              onClick={() => setUserFilter('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {showUserSuggestions && filteredSuggestions.length > 0 && (
            <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-popover border border-border rounded-md shadow-lg">
              {filteredSuggestions.map(email => (
                <button
                  key={email}
                  className="w-full px-3 py-2 text-left text-sm hover:bg-accent truncate"
                  onMouseDown={() => {
                    setUserFilter(email);
                    setShowUserSuggestions(false);
                  }}
                >
                  {email}
                </button>
              ))}
            </div>
          )}
        </div>

        {(statusFilter !== 'all' || userFilter) && (
          <Button 
            variant="ghost" 
            size="sm"
            onClick={() => {
              setStatusFilter('all');
              setUserFilter('');
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* Ticket count */}
      <p className="text-sm text-muted-foreground">
        {filteredTickets.length} ticket{filteredTickets.length !== 1 ? 's' : ''} found
      </p>

      {/* Tickets list */}
      <div className="space-y-3">
      {filteredTickets.map((ticket) => {
        const StatusIcon = statusConfig[ticket.status].icon;
        const isExpanded = expandedTicket === ticket.id;
        
        return (
                <Card 
                  key={ticket.id} 
                  className={`p-4 cursor-pointer transition-colors hover:bg-accent group ${
                    selectedTicketId === ticket.id ? 'border-primary bg-accent' : ''
                  }`}
                  onClick={() => onTicketSelect?.(ticket.id)}
                >
                  <div className={`space-y-3 ${selectedTicketId === ticket.id ? '[&_h3]:text-accent-foreground [&_.text-muted-foreground]:text-accent-foreground' : ''}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="font-mono">
                    {ticket.ticket_number}
                  </Badge>
                  <Badge 
                    variant="secondary" 
                    className={priorityConfig[ticket.priority].color}
                  >
                    {priorityConfig[ticket.priority].label}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <StatusIcon className={`h-4 w-4 ${statusConfig[ticket.status].color.replace('bg-', 'text-')}`} />
                </div>
              </div>

              <div>
                      <h3 className="font-semibold mb-1">{ticket.subject}</h3>
                      <p className="text-sm text-muted-foreground group-hover:text-accent-foreground line-clamp-2">
                        {ticket.description}
                      </p>
              </div>

              <div className="flex gap-2">
                <Select
                  value={ticket.status}
                  onValueChange={(value) => updateTicket(ticket.id, { status: value as SupportTicket['status'] })}
                >
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="in_progress">In Progress</SelectItem>
                    <SelectItem value="resolved">Resolved</SelectItem>
                    <SelectItem value="closed">Closed</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={ticket.priority}
                  onValueChange={(value) => updateTicket(ticket.id, { priority: value as SupportTicket['priority'] })}
                >
                  <SelectTrigger className="w-[120px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setExpandedTicket(isExpanded ? null : ticket.id)}
                >
                  {isExpanded ? 'Hide' : 'Notes'}
                </Button>
              </div>

              {isExpanded && (
                <div className="pt-3 border-t space-y-2">
                  <Textarea
                    placeholder="Add agent notes..."
                    value={notes[ticket.id] ?? ticket.notes ?? ''}
                    onChange={(e) => setNotes({ ...notes, [ticket.id]: e.target.value })}
                    className="min-h-[80px]"
                  />
                  <Button size="sm" onClick={() => saveNotes(ticket.id)}>
                    Save Notes
                  </Button>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-muted-foreground group-hover:text-accent-foreground pt-2 border-t flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span>Created {format(new Date(ticket.created_at), 'MMM d, yyyy HH:mm')}</span>
                  {ticket.assigned_agent_name && (
                    <span className="flex items-center gap-1 px-2 py-0.5 bg-primary/10 text-primary rounded-full">
                      <UserCheck className="h-3 w-3" />
                      {ticket.assigned_agent_name}
                    </span>
                  )}
                </div>
                {ticket.visitor_email && (
                  <span className="truncate max-w-[200px]">{ticket.visitor_email}</span>
                )}
              </div>
            </div>
          </Card>
        );
      })}
      </div>
    </div>
  );
};
