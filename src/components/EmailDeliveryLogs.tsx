import React, { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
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
import { Mail, RefreshCw, Loader2, CheckCircle, XCircle, Clock, Trash2, AlertTriangle } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";

interface EmailLog {
  id: string;
  email_type: string;
  recipient_email: string;
  subject: string;
  status: string;
  provider: string;
  provider_message_id: string | null;
  error_message: string | null;
  source_function: string;
  metadata: unknown;
  created_at: string;
  sent_at: string | null;
}

const EMAIL_TYPE_LABELS: Record<string, string> = {
  'trial_warning_3day': '3-Day Trial Warning',
  'trial_warning_2day': '2-Day Trial Warning',
  'trial_warning_1day': '1-Day Trial Warning',
  'trial_expired': 'Trial Expired',
  'welcome': 'Welcome Email',
  'daily_recap': 'Daily Recap',
  'password_reset': 'Password Reset',
  'ticket_notification': 'Ticket Notification',
  'ticket_message': 'Ticket Message',
  'agent_invitation': 'Agent Invitation',
  'support_request': 'Support Request',
};

const STATUS_CONFIG: Record<string, { color: string; icon: React.ElementType }> = {
  sent: { color: 'bg-green-500/10 text-green-500 border-green-500/30', icon: CheckCircle },
  failed: { color: 'bg-red-500/10 text-red-500 border-red-500/30', icon: XCircle },
  pending: { color: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/30', icon: Clock },
  bounced: { color: 'bg-orange-500/10 text-orange-500 border-orange-500/30', icon: AlertTriangle },
};

export function EmailDeliveryLogs() {
  const [logs, setLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const fetchLogs = async () => {
    try {
      setRefreshing(true);
      let query = supabase
        .from("email_delivery_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (filter !== "all") {
        query = query.eq("status", filter);
      }
      
      if (typeFilter !== "all") {
        query = query.eq("email_type", typeFilter);
      }

      const { data, error } = await query;

      if (error) throw error;
      setLogs(data || []);
    } catch (error) {
      console.error("Error fetching email logs:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [filter, typeFilter]);

  const clearLogs = async () => {
    try {
      const { error } = await supabase
        .from("email_delivery_logs")
        .delete()
        .lt("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());

      if (error) throw error;
      fetchLogs();
    } catch (error) {
      console.error("Error clearing old logs:", error);
    }
  };

  const getStatusBadge = (status: string) => {
    const config = STATUS_CONFIG[status] || STATUS_CONFIG.pending;
    const Icon = config.icon;
    return (
      <Badge variant="outline" className={config.color}>
        <Icon className="h-3 w-3 mr-1" />
        {status}
      </Badge>
    );
  };

  const uniqueTypes = [...new Set(logs.map(l => l.email_type))];

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Mail className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Email Delivery Logs</CardTitle>
              <CardDescription>
                Track all automated email deliveries
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="sent">Sent</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
              </SelectContent>
            </Select>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {uniqueTypes.map((type) => (
                  <SelectItem key={type} value={type}>
                    {EMAIL_TYPE_LABELS[type] || type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon"
              onClick={fetchLogs}
              disabled={refreshing}
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={clearLogs}
              title="Clear logs older than 7 days"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {logs.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Mail className="h-12 w-12 mx-auto mb-4 opacity-30" />
            <p>No email logs found</p>
          </div>
        ) : (
          <ScrollArea className="h-[400px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell>{getStatusBadge(log.status)}</TableCell>
                    <TableCell>
                      <span className="text-sm">
                        {EMAIL_TYPE_LABELS[log.email_type] || log.email_type}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm font-mono truncate max-w-[180px] block">
                        {log.recipient_email}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm truncate max-w-[200px] block" title={log.subject}>
                        {log.subject}
                      </span>
                      {log.error_message && (
                        <span className="text-xs text-red-500 block truncate max-w-[200px]" title={log.error_message}>
                          {log.error_message}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-xs font-mono text-muted-foreground">
                        {log.source_function}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-xs text-muted-foreground" title={format(new Date(log.created_at), 'PPpp')}>
                        {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
}
