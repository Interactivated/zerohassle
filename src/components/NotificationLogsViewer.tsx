import { useState, useEffect } from "react";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { 
  Bell, 
  RefreshCw, 
  Loader2, 
  CheckCircle, 
  XCircle, 
  Mail, 
  Phone, 
  MessageSquare,
  Search,
  Eye
} from "lucide-react";

interface NotificationLog {
  id: string;
  created_at: string;
  notification_type: string;
  recipient_email: string | null;
  recipient_phone: string | null;
  widget_id: string | null;
  subject: string | null;
  body: string | null;
  provider: string;
  provider_response: Json;
  success: boolean;
  error_message: string | null;
  metadata: Json;
}

export const NotificationLogsViewer = () => {
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedLog, setSelectedLog] = useState<NotificationLog | null>(null);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const query = supabase
        .from("notification_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      const { data, error } = await query;

      if (error) throw error;
      setLogs((data || []).map((log) => ({ ...log, provider: log.provider ?? "" })));
    } catch (error) {
      console.error("[NotificationLogsViewer] Error fetching logs:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const filteredLogs = logs.filter(log => {
    const matchesSearch = 
      !searchTerm ||
      log.recipient_email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.recipient_phone?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.subject?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.notification_type?.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesProvider = 
      providerFilter === "all" || log.provider === providerFilter;
    
    const matchesStatus = 
      statusFilter === "all" || 
      (statusFilter === "success" && log.success) ||
      (statusFilter === "failed" && !log.success);

    return matchesSearch && matchesProvider && matchesStatus;
  });

  const getProviderIcon = (provider: string) => {
    if (provider?.includes("sms")) return <Phone className="h-4 w-4" />;
    if (provider?.includes("whatsapp")) return <MessageSquare className="h-4 w-4" />;
    if (provider?.includes("push")) return <Bell className="h-4 w-4" />;
    return <Mail className="h-4 w-4" />;
  };

  const getProviderLabel = (provider: string) => {
    if (!provider) return "Unknown";
    if (provider === "twilio_sms") return "SMS";
    if (provider === "twilio_whatsapp") return "WhatsApp";
    if (provider === "resend") return "Email";
    if (provider === "web_push") return "Push";
    return provider;
  };

  const formatRecipient = (log: NotificationLog) => {
    if (log.recipient_phone) return log.recipient_phone;
    if (log.recipient_email) return log.recipient_email;
    return "N/A";
  };

  const uniqueProviders = [...new Set(logs.map(l => l.provider).filter(Boolean))];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-muted">
              <Bell className="h-5 w-5 text-muted-foreground" />
            </div>
            <div>
              <CardTitle className="text-lg">Notification Logs</CardTitle>
              <CardDescription>
                View all sent notifications (email, SMS, WhatsApp, push)
              </CardDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchLogs}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by recipient, subject, type..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={providerFilter} onValueChange={setProviderFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder="Provider" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Providers</SelectItem>
              {uniqueProviders.map(p => (
                <SelectItem key={p} value={p}>{getProviderLabel(p)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[120px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="success">Success</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-muted rounded-lg text-center">
            <p className="text-2xl font-bold">{logs.length}</p>
            <p className="text-xs text-muted-foreground">Total</p>
          </div>
          <div className="p-3 bg-green-500/10 rounded-lg text-center">
            <p className="text-2xl font-bold text-green-600">{logs.filter(l => l.success).length}</p>
            <p className="text-xs text-muted-foreground">Success</p>
          </div>
          <div className="p-3 bg-red-500/10 rounded-lg text-center">
            <p className="text-2xl font-bold text-red-600">{logs.filter(l => !l.success).length}</p>
            <p className="text-xs text-muted-foreground">Failed</p>
          </div>
          <div className="p-3 bg-blue-500/10 rounded-lg text-center">
            <p className="text-2xl font-bold text-blue-600">{filteredLogs.length}</p>
            <p className="text-xs text-muted-foreground">Filtered</p>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <Bell className="h-12 w-12 mx-auto mb-3 opacity-30" />
            <p className="font-medium">No notification logs found</p>
            <p className="text-sm">Notifications will appear here once sent</p>
          </div>
        ) : (
          <ScrollArea className="h-[400px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[80px]">Status</TableHead>
                  <TableHead className="w-[100px]">Provider</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Subject/Content</TableHead>
                  <TableHead className="w-[150px]">Time</TableHead>
                  <TableHead className="w-[60px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell>
                      {log.success ? (
                        <CheckCircle className="h-5 w-5 text-green-500" />
                      ) : (
                        <XCircle className="h-5 w-5 text-red-500" />
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="gap-1">
                        {getProviderIcon(log.provider)}
                        <span className="text-xs">{getProviderLabel(log.provider)}</span>
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="text-xs font-mono bg-muted px-2 py-1 rounded">
                        {log.notification_type || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs max-w-[150px] truncate">
                      {formatRecipient(log)}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-sm">
                      {log.subject || log.body?.substring(0, 50) || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(log.created_at).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button 
                            variant="ghost" 
                            size="icon"
                            onClick={() => setSelectedLog(log)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                              {log.success ? (
                                <CheckCircle className="h-5 w-5 text-green-500" />
                              ) : (
                                <XCircle className="h-5 w-5 text-red-500" />
                              )}
                              Notification Details
                            </DialogTitle>
                            <DialogDescription>
                              Sent via {getProviderLabel(log.provider)} on {new Date(log.created_at).toLocaleString()}
                            </DialogDescription>
                          </DialogHeader>
                          <div className="space-y-4 mt-4">
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Type</p>
                                <Badge variant="outline">{log.notification_type || "—"}</Badge>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Provider</p>
                                <Badge variant="outline" className="gap-1">
                                  {getProviderIcon(log.provider)}
                                  {getProviderLabel(log.provider)}
                                </Badge>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Recipient</p>
                                <p className="font-mono text-sm">{formatRecipient(log)}</p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Status</p>
                                <Badge variant={log.success ? "default" : "destructive"}>
                                  {log.success ? "Success" : "Failed"}
                                </Badge>
                              </div>
                            </div>

                            {log.subject && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Subject</p>
                                <p className="text-sm">{log.subject}</p>
                              </div>
                            )}

                            {log.body && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Body</p>
                                <pre className="text-xs bg-muted p-3 rounded-md overflow-x-auto whitespace-pre-wrap max-h-40">
                                  {log.body}
                                </pre>
                              </div>
                            )}

                            {log.error_message && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Error Message</p>
                                <p className="text-sm text-red-500 bg-red-500/10 p-2 rounded">
                                  {log.error_message}
                                </p>
                              </div>
                            )}

                            {log.provider_response && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Provider Response</p>
                                <pre className="text-xs bg-muted p-3 rounded-md overflow-x-auto max-h-32">
                                  {JSON.stringify(log.provider_response, null, 2)}
                                </pre>
                              </div>
                            )}

                            {log.metadata && Object.keys(log.metadata).length > 0 && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Metadata</p>
                                <pre className="text-xs bg-muted p-3 rounded-md overflow-x-auto max-h-32">
                                  {JSON.stringify(log.metadata, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        </DialogContent>
                      </Dialog>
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
};
