import { useState, useEffect, useRef } from "react";
import { getSupabaseClient, getSupabaseUrl, invokeWithSession } from "@/utils/widgetSupabaseClient";
import { supabase as mainSupabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ArrowLeft, Clock, CheckCircle, XCircle, AlertCircle, Send, Mail, User, Headphones, Paperclip, X, FileText, Image, File } from "lucide-react";
import { format } from "date-fns";
import { useToast } from "@/hooks/use-toast";
import { uploadAttachment as uploadTicketFile, type InvokeFunction } from "@/utils/attachmentUpload";

/**
 * Backend calls for this ticket go out as whoever is looking at it: a
 * signed-in team member (their account) or the visitor (signed chat session).
 */
const invokeAsCurrentCaller: InvokeFunction = async (name, options) => {
  const { data: { user } } = await mainSupabase.auth.getUser();
  return user ? mainSupabase.functions.invoke(name, options) : invokeWithSession(name, options);
};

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
  visitor_email: string | null;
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

interface TicketDetailWidgetProps {
  ticketId: string;
  onBack: () => void;
}

const statusConfig = {
  open: { label: 'Open', icon: Clock, color: 'text-blue-500' },
  in_progress: { label: 'In Progress', icon: Clock, color: 'text-yellow-500' },
  resolved: { label: 'Resolved', icon: CheckCircle, color: 'text-green-500' },
  closed: { label: 'Closed', icon: XCircle, color: 'text-gray-500' }
};

const priorityConfig = {
  low: { label: 'Low', color: 'text-gray-500' },
  medium: { label: 'Medium', color: 'text-blue-500' },
  high: { label: 'High', color: 'text-orange-500' },
  urgent: { label: 'Urgent', color: 'text-red-500' }
};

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

export const TicketDetailWidget = ({ ticketId, onBack }: TicketDetailWidgetProps) => {
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchTicket();
    
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    // Subscribe to ticket updates
    const ticketChannel = supabase
      .channel(`ticket-widget-${ticketId}`)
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

    // Subscribe to message updates
    const messageChannel = supabase
      .channel(`ticket-messages-${ticketId}`)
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

  const fetchTicket = async () => {
    try {
      // First try to use the main authenticated supabase client
      const { data: { user } } = await mainSupabase.auth.getUser();
      
      let data, error;
      
      if (user) {
        // User is authenticated - use main supabase client which includes JWT
        console.log('[TicketDetailWidget] Fetching as authenticated user:', user.id);
        const result = await mainSupabase.functions.invoke('get-ticket-detail', {
          body: { ticketId }
        });
        data = result.data;
        error = result.error;
      } else {
        // Not authenticated - use widget client with visitor session
        console.log('[TicketDetailWidget] Fetching as visitor (using session headers)');
        const result = await invokeWithSession('get-ticket-detail', {
          body: { ticketId }
        });
        data = result.data;
        error = result.error;
      }

      if (error) throw error;
      if (!data?.ticket) throw new Error('Ticket not found');
      
      setTicket(data.ticket);
      setMessages(data.messages || []);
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

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Limit file size to 10MB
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
      // The backend checks access to this ticket and the file, then stores it.
      const uploaded = await uploadTicketFile(attachment, { ticketId }, invokeAsCurrentCaller, getSupabaseUrl());

      return {
        url: uploaded.signedUrl,
        name: attachment.name,
        type: attachment.type,
        size: attachment.size
      };
    } catch (error) {
      console.error('Error uploading attachment:', error);
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Failed to upload attachment",
        variant: "destructive"
      });
      return null;
    } finally {
      setUploading(false);
    }
  };

  const sendMessage = async () => {
    if ((!message.trim() && !attachment) || !ticket) return;
    
    const supabase = getSupabaseClient();
    if (!supabase) {
      toast({
        title: "Error",
        description: "Connection not available",
        variant: "destructive"
      });
      return;
    }

    setSending(true);
    try {
      let attachmentData = null;
      if (attachment) {
        attachmentData = await uploadAttachment();
        if (!attachmentData && attachment) {
          // Upload failed, don't proceed
          setSending(false);
          return;
        }
      }

      const { error } = await invokeAsCurrentCaller('send-ticket-message', {
        body: { 
          ticketId: ticket.id,
          message: message.trim() || (attachment ? `Sent an attachment: ${attachment.name}` : ''),
          visitorEmail: ticket.visitor_email,
          senderType: 'visitor',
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
      fetchTicket(); // Refresh to get the new message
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

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full py-8 bg-white">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-8 bg-white">
        <AlertCircle className="h-10 w-10 text-gray-400 mb-3" />
        <p className="text-gray-600 text-sm">Ticket not found</p>
        <Button variant="outline" size="sm" className="mt-3 border-gray-300 text-gray-700" onClick={onBack}>
          Go Back
        </Button>
      </div>
    );
  }

  const StatusIcon = statusConfig[ticket.status].icon;

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="border-b border-gray-200 p-2 flex items-center gap-2 bg-gray-50">
        <Button variant="ghost" size="sm" onClick={onBack} className="text-gray-700 hover:bg-gray-200">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-0.5">
            <Badge variant="outline" className="font-mono text-xs border-gray-300 text-gray-700 bg-white">
              {ticket.ticket_number}
            </Badge>
            <Badge variant="secondary" className={`text-xs ${priorityConfig[ticket.priority].color} bg-gray-100`}>
              {priorityConfig[ticket.priority].label}
            </Badge>
          </div>
          <h2 className="text-sm font-semibold truncate text-gray-900">{ticket.subject}</h2>
        </div>
        <div className="flex items-center gap-1">
          <StatusIcon className={`h-4 w-4 ${statusConfig[ticket.status].color}`} />
        </div>
      </div>

      <ScrollArea className="flex-1 bg-gray-50">
        <div className="p-3 space-y-3">
          <Card className="bg-white border-gray-200 shadow-sm">
            <CardHeader className="p-3">
              <CardTitle className="text-sm text-gray-900">Description</CardTitle>
            </CardHeader>
            <CardContent className="p-3 pt-0">
              <p className="text-xs whitespace-pre-wrap text-gray-600">{ticket.description}</p>
            </CardContent>
          </Card>

          <Card className="bg-white border-gray-200 shadow-sm">
            <CardHeader className="p-3">
              <CardTitle className="text-sm text-gray-900">Information</CardTitle>
            </CardHeader>
            <CardContent className="p-3 pt-0 space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <Clock className="h-3 w-3 text-gray-400" />
                <span className="font-medium text-gray-700">Created:</span>
                <span className="text-gray-500">
                  {format(new Date(ticket.created_at), 'MMM d, HH:mm')}
                </span>
              </div>

              {ticket.visitor_email && (
                <div className="flex items-center gap-2">
                  <Mail className="h-3 w-3 text-gray-400" />
                  <span className="font-medium text-gray-700">Email:</span>
                  <span className="text-gray-500 truncate">{ticket.visitor_email}</span>
                </div>
              )}

              {ticket.resolved_at && (
                <div className="flex items-center gap-2">
                  <CheckCircle className="h-3 w-3 text-green-500" />
                  <span className="font-medium text-gray-700">Resolved:</span>
                  <span className="text-gray-500">
                    {format(new Date(ticket.resolved_at), 'MMM d, HH:mm')}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Message History */}
          {messages.length > 0 && (
            <Card className="bg-white border-gray-200 shadow-sm">
              <CardHeader className="p-3">
                <CardTitle className="text-sm text-gray-900">Conversation</CardTitle>
              </CardHeader>
              <CardContent className="p-3 pt-0 space-y-3">
                {messages.map((msg) => {
                  const FileIcon = msg.attachment_type ? getFileIcon(msg.attachment_type) : File;
                  return (
                    <div 
                      key={msg.id} 
                      className={`p-2 rounded-lg ${
                        msg.sender_type === 'visitor' 
                          ? 'bg-blue-50 border border-blue-100 ml-4' 
                          : 'bg-gray-100 border border-gray-200 mr-4'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        {msg.sender_type === 'visitor' ? (
                          <User className="h-3 w-3 text-blue-500" />
                        ) : (
                          <Headphones className="h-3 w-3 text-gray-500" />
                        )}
                        <span className={`text-xs font-medium ${
                          msg.sender_type === 'visitor' ? 'text-blue-700' : 'text-gray-700'
                        }`}>
                          {msg.sender_type === 'visitor' ? 'You' : (msg.sender_name || 'Support Agent')}
                        </span>
                        <span className="text-xs text-gray-400 ml-auto">
                          {format(new Date(msg.created_at), 'MMM d, HH:mm')}
                        </span>
                      </div>
                      <p className="text-xs text-gray-700 whitespace-pre-wrap">{msg.content}</p>
                      
                      {/* Attachment display */}
                      {msg.attachment_url && (
                        <a 
                          href={msg.attachment_url} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="mt-2 flex items-center gap-2 p-2 bg-white border border-gray-200 rounded text-xs hover:bg-gray-50 transition-colors"
                        >
                          <FileIcon className="h-4 w-4 text-gray-500" />
                          <div className="flex-1 min-w-0">
                            <p className="text-gray-700 truncate">{msg.attachment_name || 'Attachment'}</p>
                            {msg.attachment_size && (
                              <p className="text-gray-400">{formatFileSize(msg.attachment_size)}</p>
                            )}
                          </div>
                        </a>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          <Card className="bg-white border-gray-200 shadow-sm">
            <CardHeader className="p-3">
              <CardTitle className="text-sm text-gray-900">Send Response</CardTitle>
            </CardHeader>
            <CardContent className="p-3 pt-0 space-y-2">
              <Textarea
                placeholder="Type your response..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="min-h-[80px] text-xs bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
              />
              
              {/* Attachment preview */}
              {attachment && (
                <div className="flex items-center gap-2 p-2 bg-gray-50 border border-gray-200 rounded text-xs">
                  <Paperclip className="h-3 w-3 text-gray-500" />
                  <span className="flex-1 truncate text-gray-700">{attachment.name}</span>
                  <span className="text-gray-400">{formatFileSize(attachment.size)}</span>
                  <button 
                    onClick={removeAttachment}
                    className="p-1 hover:bg-gray-200 rounded"
                  >
                    <X className="h-3 w-3 text-gray-500" />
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
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="border-gray-300 text-gray-700"
                  disabled={sending || uploading}
                >
                  <Paperclip className="h-3 w-3" />
                </Button>
                <Button 
                  size="sm"
                  onClick={sendMessage} 
                  disabled={sending || uploading || (!message.trim() && !attachment)}
                  className="flex-1"
                >
                  <Send className="h-3 w-3 mr-2" />
                  {uploading ? "Uploading..." : sending ? "Sending..." : "Send"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </ScrollArea>
    </div>
  );
};
