import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, Clock, CheckCircle, XCircle, AlertCircle, Mail, Calendar, User, Send, UserPlus, Headphones, Paperclip, X, FileText, Image, File, UserCheck, MoreVertical, RefreshCw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  widget_id: string;
  assigned_agent_id: string | null;
  assigned_agent_name: string | null;
  assigned_agent_email?: string | null;
  assigned_at: string | null;
}

interface TicketMessage {
  id: string;
  content: string;
  sender_type: 'visitor' | 'agent';
  sender_name: string | null;
  sender_email: string | null;
  created_at: string;
  attachment_url?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  attachment_size?: number | null;
}

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const getFileIcon = (fileType: string) => {
  if (fileType.startsWith('image/')) return Image;
  if (fileType.includes('pdf') || fileType.includes('document')) return FileText;
  return File;
};

interface TicketDetailViewProps {
  ticketId: string;
  onBack: () => void;
}

const statusConfig = {
  open: { label: 'Open', icon: Clock, color: 'bg-blue-500 text-blue-500' },
  in_progress: { label: 'In Progress', icon: Clock, color: 'bg-yellow-500 text-yellow-500' },
  resolved: { label: 'Resolved', icon: CheckCircle, color: 'bg-green-500 text-green-500' },
  closed: { label: 'Closed', icon: XCircle, color: 'bg-gray-500 text-gray-500' }
};

const priorityConfig = {
  low: { label: 'Low', variant: 'secondary' as const, color: 'text-gray-500' },
  medium: { label: 'Medium', variant: 'default' as const, color: 'text-blue-500' },
  high: { label: 'High', variant: 'default' as const, color: 'text-orange-500' },
  urgent: { label: 'Urgent', variant: 'destructive' as const, color: 'text-red-500' }
};

interface AssignableAgent {
  user_id: string;
  name: string;
  email: string;
}

export const TicketDetailView = ({ ticketId, onBack }: TicketDetailViewProps) => {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [message, setMessage] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [assignEmail, setAssignEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [availableAgents, setAvailableAgents] = useState<AssignableAgent[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchTicket();
    
    // Set up realtime subscription for ticket updates
    const ticketChannel = supabase
      .channel(`ticket-detail-${ticketId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'support_tickets',
          filter: `id=eq.${ticketId}`
        },
        () => {
          fetchTicket();
        }
      )
      .subscribe();

    // Set up realtime subscription for new messages
    const messageChannel = supabase
      .channel(`ticket-messages-admin-${ticketId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ticket_messages',
          filter: `ticket_id=eq.${ticketId}`
        },
        () => {
          fetchTicket();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ticketChannel);
      supabase.removeChannel(messageChannel);
    };
  }, [ticketId]);

  useEffect(() => {
    // Scroll to bottom when messages change
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const fetchTicket = async () => {
    try {
      // Use edge function to bypass RLS issues
      const { data, error } = await supabase.functions.invoke('get-ticket-detail', {
        body: { ticketId }
      });

      if (error) throw error;
      if (!data?.ticket) throw new Error('Ticket not found');
      
      setTicket(data.ticket);
      setNotes(data.ticket.notes || '');
      setMessages(data.messages || []);

      // Fetch available agents for this widget
      if (data.ticket.widget_id) {
        fetchAvailableAgents(data.ticket.widget_id);
      }
    } catch (error) {
      console.error('Error fetching ticket:', error);
      toast({
        title: "Error",
        description: "Failed to load ticket details",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchAvailableAgents = async (widgetId: string) => {
    setLoadingAgents(true);
    try {
      const { data, error } = await supabase.functions.invoke('get-widget-agents', {
        body: { widgetId }
      });

      if (error) throw error;
      setAvailableAgents(data.agents || []);
    } catch (error) {
      console.error('Error fetching agents:', error);
    } finally {
      setLoadingAgents(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        toast({
          title: "File too large",
          description: "Maximum file size is 10MB",
          variant: "destructive"
        });
        return;
      }
      setAttachment(file);
    }
  };

  const removeAttachment = () => {
    setAttachment(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const uploadAttachment = async (): Promise<{ url: string; name: string; type: string; size: number } | null> => {
    if (!attachment) return null;

    setUploading(true);
    try {
      const fileExt = attachment.name.split('.').pop();
      const fileName = `ticket-${ticketId}/${Date.now()}.${fileExt}`;

      const { data, error } = await supabase.storage
        .from('chat-attachments')
        .upload(fileName, attachment);

      if (error) throw error;

      // Generate signed URL instead of public URL for security
      const { data: signedUrlData, error: signedUrlError } = await supabase.storage
        .from('chat-attachments')
        .createSignedUrl(fileName, 86400); // 24 hour expiry

      if (signedUrlError || !signedUrlData?.signedUrl) {
        throw new Error('Failed to generate attachment URL');
      }

      return {
        url: signedUrlData.signedUrl,
        name: attachment.name,
        type: attachment.type,
        size: attachment.size
      };
    } catch (error) {
      console.error('Error uploading attachment:', error);
      toast({
        title: "Upload failed",
        description: "Failed to upload attachment",
        variant: "destructive"
      });
      return null;
    } finally {
      setUploading(false);
    }
  };

  const updateTicket = async (updates: Partial<SupportTicket>) => {
    if (!ticket) return;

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
      
      console.log('[TicketDetailView] Updating ticket:', ticket.id, 'User:', user.id);
      
      const { data, error } = await supabase.functions.invoke('update-support-ticket', {
        body: { ticketId: ticket.id, ...updates }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Ticket updated successfully"
      });
      
      fetchTicket();
    } catch (error) {
      console.error('Error updating ticket:', error);
      toast({
        title: "Error",
        description: "Failed to update ticket",
        variant: "destructive"
      });
    }
  };

  const saveNotes = async () => {
    setSavingNotes(true);
    await updateTicket({ notes });
    setSavingNotes(false);
  };

  const sendMessage = async () => {
    if ((!message.trim() && !attachment) || !ticket) return;
    
    setSending(true);
    try {
      let attachmentData = null;
      if (attachment) {
        attachmentData = await uploadAttachment();
        if (!attachmentData && attachment) {
          setSending(false);
          return;
        }
      }

      // Get current user info for agent details
      const { data: { user } } = await supabase.auth.getUser();
      
      const { error } = await supabase.functions.invoke('send-ticket-message', {
        body: { 
          ticketId: ticket.id,
          message: message.trim() || (attachment ? `Sent an attachment: ${attachment.name}` : ''),
          visitorEmail: ticket.visitor_email,
          senderType: 'agent',
          senderName: user?.email?.split('@')[0] || 'Support Agent',
          senderUserId: user?.id,
          ...(attachmentData && {
            attachmentUrl: attachmentData.url,
            attachmentName: attachmentData.name,
            attachmentType: attachmentData.type,
            attachmentSize: attachmentData.size
          })
        }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Message sent successfully"
      });
      
      setMessage("");
      removeAttachment();
      fetchTicket();
    } catch (error) {
      console.error('Error sending message:', error);
      toast({
        title: "Error",
        description: "Failed to send message",
        variant: "destructive"
      });
    } finally {
      setSending(false);
    }
  };

  const sendEmail = async () => {
    if (!emailSubject.trim() || !emailBody.trim() || !ticket?.visitor_email) return;
    
    setSending(true);
    try {
      const { error } = await supabase.functions.invoke('send-ticket-email', {
        body: { 
          ticketId: ticket.id,
          to: ticket.visitor_email,
          subject: emailSubject.trim(),
          body: emailBody.trim()
        }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Email sent successfully"
      });
      
      setEmailSubject("");
      setEmailBody("");
    } catch (error) {
      console.error('Error sending email:', error);
      toast({
        title: "Error",
        description: "Failed to send email",
        variant: "destructive"
      });
    } finally {
      setSending(false);
    }
  };

  const assignTicketToAgent = async (agentUserId: string | null) => {
    if (!ticket) return;
    
    setAssigning(true);
    try {
      const selectedAgent = availableAgents.find(a => a.user_id === agentUserId);
      
      const { error } = await supabase.functions.invoke('assign-ticket', {
        body: { 
          ticketId: ticket.id,
          agentUserId: agentUserId,
          agentName: selectedAgent?.name || null,
          agentEmail: selectedAgent?.email || null,
          sendNotification: true
        }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: agentUserId ? `Ticket assigned to ${selectedAgent?.name || 'agent'}` : "Ticket unassigned"
      });
      
      fetchTicket();
    } catch (error) {
      console.error('Error assigning ticket:', error);
      toast({
        title: "Error",
        description: "Failed to assign ticket",
        variant: "destructive"
      });
    } finally {
      setAssigning(false);
    }
  };

  const assignTicket = async () => {
    if (!assignEmail.trim()) return;
    
    // Find agent by email for legacy support
    const agent = availableAgents.find(a => a.email.toLowerCase() === assignEmail.trim().toLowerCase());
    
    if (agent) {
      await assignTicketToAgent(agent.user_id);
    } else {
      // Fall back to old behavior - just send notification
      try {
        const { error } = await supabase.functions.invoke('assign-ticket', {
          body: { 
            ticketId: ticket?.id,
            agentEmail: assignEmail.trim(),
            sendNotification: true
          }
        });

        if (error) throw error;

        toast({
          title: "Success",
          description: "Notification sent to " + assignEmail.trim()
        });
      } catch (error) {
        console.error('Error assigning ticket:', error);
        toast({
          title: "Error",
          description: "Failed to assign ticket",
          variant: "destructive"
        });
      }
    }
    
    setAssignEmail("");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Ticket not found</p>
        <Button variant="outline" className="mt-4" onClick={onBack}>
          Go Back
        </Button>
      </div>
    );
  }

  const StatusIcon = statusConfig[ticket.status].icon;

  return (
    <div className="flex flex-col h-full">
      <div className="border-b p-3 flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={onBack}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <Badge variant="outline" className="font-mono">
              {ticket.ticket_number}
            </Badge>
            <Badge variant={priorityConfig[ticket.priority].variant}>
              {priorityConfig[ticket.priority].label}
            </Badge>
            {ticket.assigned_agent_name && (
              <Badge variant="secondary" className="text-xs">
                <UserCheck className="h-3 w-3 mr-1" />
                {ticket.assigned_agent_name}
              </Badge>
            )}
          </div>
          <h2 className="text-lg font-semibold truncate">{ticket.subject}</h2>
          {ticket.visitor_email && (
            <p className="text-xs text-muted-foreground truncate">
              <Mail className="h-3 w-3 inline mr-1" />
              {ticket.visitor_email}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <StatusIcon className={`h-5 w-5 ${statusConfig[ticket.status].color.split(' ')[1]}`} />
          <span className="text-sm font-medium hidden sm:inline">{statusConfig[ticket.status].label}</span>
          
          {/* Reassign dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" disabled={loadingAgents || assigning}>
                {assigning ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <MoreVertical className="h-4 w-4" />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Reassign Ticket</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {loadingAgents ? (
                <DropdownMenuItem disabled>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Loading agents...
                </DropdownMenuItem>
              ) : availableAgents.length === 0 ? (
                <DropdownMenuItem disabled>No agents available</DropdownMenuItem>
              ) : (
                <>
                  {availableAgents.map((agent) => (
                    <DropdownMenuItem
                      key={agent.user_id}
                      onClick={() => assignTicketToAgent(agent.user_id)}
                      disabled={ticket.assigned_agent_id === agent.user_id}
                    >
                      <User className="h-4 w-4 mr-2" />
                      <div className="flex flex-col">
                        <span>{agent.name}</span>
                        <span className="text-xs text-muted-foreground">{agent.email}</span>
                      </div>
                      {ticket.assigned_agent_id === agent.user_id && (
                        <Badge variant="secondary" className="ml-auto text-xs">Current</Badge>
                      )}
                    </DropdownMenuItem>
                  ))}
                  {ticket.assigned_agent_id && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => assignTicketToAgent(null)}>
                        <X className="h-4 w-4 mr-2" />
                        Unassign
                      </DropdownMenuItem>
                    </>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {/* Status & Priority Controls */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ticket Status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Status</label>
                  <Select
                    value={ticket.status}
                    onValueChange={(value) => updateTicket({ status: value as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="open">Open</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                      <SelectItem value="resolved">Resolved</SelectItem>
                      <SelectItem value="closed">Closed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Priority</label>
                  <Select
                    value={ticket.priority}
                    onValueChange={(value) => updateTicket({ priority: value as any })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="low">Low</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Ticket Details */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Description</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap">{ticket.description}</p>
            </CardContent>
          </Card>

          {/* Ticket Information */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-2 text-sm">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">Created:</span>
                <span className="text-muted-foreground">
                  {format(new Date(ticket.created_at), 'MMM d, yyyy HH:mm')}
                </span>
              </div>

              {ticket.updated_at && ticket.updated_at !== ticket.created_at && (
                <div className="flex items-center gap-2 text-sm">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">Last Updated:</span>
                  <span className="text-muted-foreground">
                    {format(new Date(ticket.updated_at), 'MMM d, yyyy HH:mm')}
                  </span>
                </div>
              )}

              {ticket.resolved_at && (
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle className="h-4 w-4 text-green-500" />
                  <span className="font-medium">Resolved:</span>
                  <span className="text-muted-foreground">
                    {format(new Date(ticket.resolved_at), 'MMM d, yyyy HH:mm')}
                  </span>
                </div>
              )}

              {ticket.visitor_email && (
                <div className="flex items-center gap-2 text-sm">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">Customer:</span>
                  <span className="text-muted-foreground">{ticket.visitor_email}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Conversation History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Conversation</CardTitle>
              <CardDescription>
                Message history with the visitor
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {messages.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No messages yet. Start the conversation below.
                </p>
              ) : (
                <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                  {messages.map((msg) => {
                    const FileIcon = msg.attachment_type ? getFileIcon(msg.attachment_type) : File;
                    return (
                      <div 
                        key={msg.id} 
                        className={`p-3 rounded-lg ${
                          msg.sender_type === 'visitor' 
                            ? 'bg-muted/50 border border-border mr-8' 
                            : 'bg-primary/10 border border-primary/20 ml-8'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          {msg.sender_type === 'visitor' ? (
                            <User className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <Headphones className="h-4 w-4 text-primary" />
                          )}
                          <span className={`text-sm font-medium ${
                            msg.sender_type === 'visitor' ? 'text-muted-foreground' : 'text-primary'
                          }`}>
                            {msg.sender_type === 'visitor' 
                              ? (msg.sender_name || msg.sender_email || 'Visitor') 
                              : (msg.sender_name || 'Support Agent')}
                          </span>
                          <span className="text-xs text-muted-foreground ml-auto">
                            {format(new Date(msg.created_at), 'MMM d, HH:mm')}
                          </span>
                        </div>
                        <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                        
                        {msg.attachment_url && (
                          <a 
                            href={msg.attachment_url} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="mt-2 flex items-center gap-2 p-2 bg-background border border-border rounded text-sm hover:bg-muted transition-colors"
                          >
                            <FileIcon className="h-4 w-4 text-muted-foreground" />
                            <div className="flex-1 min-w-0">
                              <p className="truncate">{msg.attachment_name || 'Attachment'}</p>
                              {msg.attachment_size && (
                                <p className="text-xs text-muted-foreground">{formatFileSize(msg.attachment_size)}</p>
                              )}
                            </div>
                          </a>
                        )}
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
              
              <Separator />
              
              {/* Reply Form */}
              <div className="space-y-3">
                <Textarea
                  placeholder="Type your reply to the visitor..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="min-h-[80px]"
                />
                
                {attachment && (
                  <div className="flex items-center gap-2 p-2 bg-muted border border-border rounded text-sm">
                    <Paperclip className="h-4 w-4 text-muted-foreground" />
                    <span className="flex-1 truncate">{attachment.name}</span>
                    <span className="text-muted-foreground">{formatFileSize(attachment.size)}</span>
                    <button 
                      onClick={removeAttachment}
                      className="p-1 hover:bg-background rounded"
                    >
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </div>
                )}
                
                <div className="flex gap-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                    className="hidden"
                    accept="image/*,.pdf,.doc,.docx,.txt"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending || uploading}
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                  <Button 
                    onClick={sendMessage} 
                    disabled={sending || uploading || (!message.trim() && !attachment)}
                    className="flex-1"
                  >
                    <Send className="h-4 w-4 mr-2" />
                    {uploading ? "Uploading..." : sending ? "Sending..." : "Send Reply"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Send Email */}
          {ticket.visitor_email && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Send Email</CardTitle>
                <CardDescription>
                  Send an email to {ticket.visitor_email}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  placeholder="Email subject..."
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                />
                <Textarea
                  placeholder="Email body..."
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="min-h-[120px]"
                />
                <Button 
                  onClick={sendEmail} 
                  disabled={sending || !emailSubject.trim() || !emailBody.trim()}
                >
                  <Mail className="h-4 w-4 mr-2" />
                  {sending ? "Sending..." : "Send Email"}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Assign Ticket */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <UserCheck className="h-4 w-4" />
                Assigned Agent
              </CardTitle>
              <CardDescription>
                {ticket.assigned_agent_name 
                  ? `Currently assigned to ${ticket.assigned_agent_name}`
                  : "This ticket is not assigned to anyone"
                }
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Current assignment display */}
              {ticket.assigned_agent_id && (
                <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                    <User className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{ticket.assigned_agent_name || 'Unknown Agent'}</p>
                    {ticket.assigned_agent_email && (
                      <p className="text-sm text-muted-foreground truncate">{ticket.assigned_agent_email}</p>
                    )}
                    {ticket.assigned_at && (
                      <p className="text-xs text-muted-foreground">
                        Assigned {format(new Date(ticket.assigned_at), 'MMM d, yyyy HH:mm')}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => assignTicketToAgent(null)}
                    disabled={assigning}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {/* Agent dropdown for reassignment */}
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  {ticket.assigned_agent_id ? 'Reassign to' : 'Assign to'}
                </label>
                {loadingAgents ? (
                  <div className="flex items-center gap-2 py-2 text-muted-foreground">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"></div>
                    <span className="text-sm">Loading agents...</span>
                  </div>
                ) : availableAgents.length > 0 ? (
                  <Select
                    value=""
                    onValueChange={(value) => assignTicketToAgent(value)}
                    disabled={assigning}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select an agent..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableAgents
                        .filter(agent => agent.user_id !== ticket.assigned_agent_id)
                        .map(agent => (
                          <SelectItem key={agent.user_id} value={agent.user_id}>
                            <div className="flex items-center gap-2">
                              <span>{agent.name}</span>
                              <span className="text-muted-foreground text-xs">({agent.email})</span>
                            </div>
                          </SelectItem>
                        ))
                      }
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="text-sm text-muted-foreground">No other agents available</p>
                )}
              </div>

              {/* Manual email assignment fallback */}
              <Separator />
              <div className="space-y-2">
                <label className="text-sm font-medium text-muted-foreground">Or notify by email</label>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    placeholder="Email address..."
                    value={assignEmail}
                    onChange={(e) => setAssignEmail(e.target.value)}
                    className="flex-1"
                  />
                  <Button 
                    onClick={assignTicket} 
                    disabled={!assignEmail.trim() || assigning}
                    variant="outline"
                  >
                    <Mail className="h-4 w-4 mr-2" />
                    Notify
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Agent Notes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Agent Notes</CardTitle>
              <CardDescription>
                Internal notes visible only to support agents
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                placeholder="Add notes about this ticket..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-[120px]"
              />
              <Button 
                onClick={saveNotes} 
                disabled={savingNotes || notes === (ticket.notes || '')}
              >
                {savingNotes ? "Saving..." : "Save Notes"}
              </Button>
            </CardContent>
          </Card>
        </div>
      </ScrollArea>
    </div>
  );
};
