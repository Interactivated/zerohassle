import { useState, useEffect, useCallback } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/components/ui/use-toast";
import { 
  ArrowLeft, 
  RefreshCw, 
  CheckCircle, 
  AlertTriangle, 
  XCircle,
  Database,
  Shield,
  HardDrive,
  Bot,
  Mail,
  CreditCard,
  Activity,
  Clock
} from "lucide-react";

interface ServiceHealth {
  name: string;
  status: "healthy" | "degraded" | "unhealthy";
  latency?: number;
  message?: string;
  lastChecked: string;
}

interface HealthCheckResponse {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  services: ServiceHealth[];
  summary: {
    total: number;
    healthy: number;
    degraded: number;
    unhealthy: number;
  };
  error?: string;
}

const serviceIcons: Record<string, typeof Database> = {
  "Database": Database,
  "Authentication": Shield,
  "File Storage": HardDrive,
  "AI Service (OpenAI)": Bot,
  "Email Service (Resend)": Mail,
  "Payment Service (Stripe)": CreditCard,
};

const statusColors = {
  healthy: "bg-green-500",
  degraded: "bg-yellow-500",
  unhealthy: "bg-red-500",
};

const statusBadgeVariants = {
  healthy: "bg-green-100 text-green-800 border-green-200",
  degraded: "bg-yellow-100 text-yellow-800 border-yellow-200",
  unhealthy: "bg-red-100 text-red-800 border-red-200",
};

export default function AdminHealthCheck() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [healthData, setHealthData] = useState<HealthCheckResponse | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const fetchHealthStatus = useCallback(async (showToast = false) => {
    try {
      setRefreshing(true);
      const { data, error } = await supabase.functions.invoke("health-check");
      
      if (error) throw error;
      
      setHealthData(data);
      setLastRefresh(new Date());
      
      if (showToast) {
        toast({
          title: "Health check complete",
          description: `Overall status: ${data.status}`,
        });
      }
    } catch (error) {
      console.error("Health check failed:", error);
      toast({
        title: "Health check failed",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchHealthStatus();
  }, [fetchHealthStatus]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!autoRefresh) return;
    
    const interval = setInterval(() => {
      fetchHealthStatus();
    }, 30000);
    
    return () => clearInterval(interval);
  }, [autoRefresh, fetchHealthStatus]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "healthy":
        return <CheckCircle className="h-5 w-5 text-green-500" />;
      case "degraded":
        return <AlertTriangle className="h-5 w-5 text-yellow-500" />;
      case "unhealthy":
        return <XCircle className="h-5 w-5 text-red-500" />;
      default:
        return null;
    }
  };

  const getOverallStatusColor = (status?: string) => {
    switch (status) {
      case "healthy":
        return "from-green-500 to-emerald-600";
      case "degraded":
        return "from-yellow-500 to-orange-600";
      case "unhealthy":
        return "from-red-500 to-rose-600";
      default:
        return "from-gray-500 to-gray-600";
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Activity className="h-12 w-12 animate-pulse text-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Running health checks...</p>
        </div>
      </div>
    );
  }

  const healthyPercentage = healthData ? 
    Math.round((healthData.summary.healthy / healthData.summary.total) * 100) : 0;

  return (
    <>
      <SEOHead
        title="System Health - ZeroHassle AI Admin"
        description="Monitor system health and service status in real-time."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
      <div className="container max-w-6xl mx-auto py-8 px-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <Button
              variant="ghost"
              onClick={() => navigate("/admin/settings")}
              className="mb-4"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Settings
            </Button>
            <h1 className="text-3xl font-bold">System Health Dashboard</h1>
            <p className="text-muted-foreground mt-1">
              Real-time monitoring of all services and integrations
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded"
              />
              Auto-refresh (30s)
            </label>
            <Button
              onClick={() => fetchHealthStatus(true)}
              disabled={refreshing}
              variant="outline"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Overall Status Card */}
        <Card className={`mb-8 border-0 bg-gradient-to-r ${getOverallStatusColor(healthData?.status)} text-white`}>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-white/80 text-sm font-medium">Overall System Status</p>
                <h2 className="text-4xl font-bold capitalize mt-1">
                  {healthData?.status || "Unknown"}
                </h2>
                <p className="text-white/80 text-sm mt-2">
                  {healthData?.summary.healthy} of {healthData?.summary.total} services operational
                </p>
              </div>
              <div className="text-right">
                <div className="text-6xl font-bold">{healthyPercentage}%</div>
                <p className="text-white/80 text-sm">Uptime</p>
              </div>
            </div>
            <Progress 
              value={healthyPercentage} 
              className="mt-4 h-2 bg-white/20" 
            />
          </CardContent>
        </Card>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <Card className="border-green-200 bg-green-50">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-green-500 flex items-center justify-center">
                <CheckCircle className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-2xl font-bold text-green-700">{healthData?.summary.healthy || 0}</p>
                <p className="text-sm text-green-600">Healthy Services</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-yellow-200 bg-yellow-50">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-yellow-500 flex items-center justify-center">
                <AlertTriangle className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-2xl font-bold text-yellow-700">{healthData?.summary.degraded || 0}</p>
                <p className="text-sm text-yellow-600">Degraded Services</p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-red-200 bg-red-50">
            <CardContent className="p-4 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-red-500 flex items-center justify-center">
                <XCircle className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-2xl font-bold text-red-700">{healthData?.summary.unhealthy || 0}</p>
                <p className="text-sm text-red-600">Unhealthy Services</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Services Grid */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Service Status
            </CardTitle>
            <CardDescription>
              {lastRefresh && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Last updated: {lastRefresh.toLocaleTimeString()}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {healthData?.services.map((service) => {
                const Icon = serviceIcons[service.name] || Activity;
                return (
                  <Card key={service.name} className="border">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className={`h-10 w-10 rounded-lg ${statusColors[service.status]} bg-opacity-10 flex items-center justify-center`}>
                            <Icon className={`h-5 w-5 ${
                              service.status === "healthy" ? "text-green-600" :
                              service.status === "degraded" ? "text-yellow-600" : "text-red-600"
                            }`} />
                          </div>
                          <div>
                            <h4 className="font-semibold">{service.name}</h4>
                            <p className="text-sm text-muted-foreground">{service.message}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <Badge className={statusBadgeVariants[service.status]}>
                            {service.status}
                          </Badge>
                          {service.latency && (
                            <p className="text-xs text-muted-foreground mt-1">
                              {service.latency}ms
                            </p>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Timestamp Footer */}
        <div className="mt-6 text-center text-sm text-muted-foreground">
          <p>Health data as of {healthData?.timestamp ? new Date(healthData.timestamp).toLocaleString() : "N/A"}</p>
        </div>
      </div>
    </div>
    </>
  );
}
