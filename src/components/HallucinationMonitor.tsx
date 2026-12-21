import { useEffect, useState, useCallback } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Link2Off, SearchX, TrendingDown, Database, RefreshCw, CheckCircle2, XCircle } from "lucide-react";
import { format, subDays } from "date-fns";
import { toast } from "sonner";

interface HallucinationStats {
  totalEvents: number;
  urlStripped: number;
  zeroRag: number;
  lowConfidence: number;
  hallucinationRate: number;
  trend: { date: string; count: number; type: string }[];
}

interface EmbeddingHealth {
  totalRows: number;
  embeddedRows: number;
  coverage: number; // percentage
  status: 'healthy' | 'degraded' | 'critical';
}

interface HallucinationMonitorProps {
  widgetId: string;
  totalConversations?: number;
}

export function HallucinationMonitor({ widgetId, totalConversations }: HallucinationMonitorProps) {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<HallucinationStats | null>(null);
  const [embeddingHealth, setEmbeddingHealth] = useState<EmbeddingHealth | null>(null);
  const [backfilling, setBackfilling] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      setLoading(true);
      const since = subDays(new Date(), 30).toISOString();

      const [hallucinationResult, embeddingResult] = await Promise.all([
        supabase
          .from("hallucination_logs")
          .select("*")
          .eq("widget_id", widgetId)
          .gte("created_at", since)
          .order("created_at", { ascending: true }),
        // Count total rows and embedded rows for this widget
        Promise.all([
          supabase
            .from("csv_knowledge_data")
            .select("id", { count: "exact", head: true })
            .eq("widget_id", widgetId),
          supabase
            .from("csv_knowledge_data")
            .select("id", { count: "exact", head: true })
            .eq("widget_id", widgetId)
            .not("embedding", "is", null),
        ]),
      ]);

      // Hallucination stats
      const rows = hallucinationResult.data || [];
      const urlStripped = rows.filter((r) => r.event_type === "url_stripped").reduce((sum, r) => sum + (r.urls_stripped_count || 0), 0);
      const zeroRag = rows.filter((r) => r.event_type === "zero_rag").length;
      const lowConfidence = rows.filter((r) => r.event_type === "low_confidence").length;
      const totalEvents = rows.length;
      const hallucinationRate =
        totalConversations && totalConversations > 0
          ? Math.min(100, Math.round((totalEvents / totalConversations) * 100))
          : 0;

      const trendMap: Record<string, Record<string, number>> = {};
      for (let i = 13; i >= 0; i--) {
        const d = format(subDays(new Date(), i), "MMM d");
        trendMap[d] = { url_stripped: 0, zero_rag: 0, low_confidence: 0 };
      }
      for (const row of rows) {
        const d = format(new Date(row.created_at), "MMM d");
        if (trendMap[d]) trendMap[d][row.event_type] = (trendMap[d][row.event_type] || 0) + 1;
      }
      const trend: { date: string; count: number; type: string }[] = [];
      for (const [date, counts] of Object.entries(trendMap)) {
        for (const [type, count] of Object.entries(counts)) {
          trend.push({ date, count, type });
        }
      }

      setStats({ totalEvents, urlStripped, zeroRag, lowConfidence, hallucinationRate, trend });

      // Embedding health
      const [totalResult, embeddedResult] = embeddingResult;
      const totalRows = totalResult.count ?? 0;
      const embeddedRows = embeddedResult.count ?? 0;
      const coverage = totalRows > 0 ? Math.round((embeddedRows / totalRows) * 100) : 100;
      const status = totalRows === 0 ? 'healthy' : coverage >= 90 ? 'healthy' : coverage >= 50 ? 'degraded' : 'critical';
      setEmbeddingHealth({ totalRows, embeddedRows, coverage, status });
    } catch (err) {
      console.error("[HallucinationMonitor] Failed to fetch stats:", err);
    } finally {
      setLoading(false);
    }
  }, [widgetId, totalConversations]);

  useEffect(() => {
    if (widgetId) fetchStats();
  }, [widgetId, fetchStats]);

  const handleBackfillEmbeddings = async () => {
    setBackfilling(true);
    try {
      const { data, error } = await supabase.functions.invoke('regenerate-embeddings', {
        body: { widgetId, type: 'all' },
      });
      if (error) throw error;
      toast.success(`Embedding backfill complete: ${data?.results?.csv?.embedded ?? 0} CSV rows + ${data?.results?.docs?.embedded ?? 0} docs embedded.${data?.fallbackEmbeddingCount > 0 ? ` (${data.fallbackEmbeddingCount} used system fallback)` : ''}`);
      await fetchStats();
    } catch (err) {
      toast.error(`Backfill failed: ${getErrorMessage(err, 'Unknown error')}`);
    } finally {
      setBackfilling(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-20" />)}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!stats) return null;

  const rateBadgeVariant = stats.hallucinationRate > 20 ? "destructive" : "secondary";

  const embeddingStatusIcon = embeddingHealth?.status === 'healthy'
    ? <CheckCircle2 className="w-4 h-4 text-green-500" />
    : embeddingHealth?.status === 'degraded'
    ? <AlertTriangle className="w-4 h-4 text-yellow-500" />
    : <XCircle className="w-4 h-4 text-destructive" />;

  const embeddingStatusLabel = embeddingHealth?.status === 'healthy'
    ? 'Full semantic search active'
    : embeddingHealth?.status === 'degraded'
    ? 'Partial embeddings — keyword fallback active'
    : 'No embeddings — keyword-only mode';

  return (
    <Card className="col-span-1 lg:col-span-2">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-warning" />
            AI Quality & Embedding Health
          </CardTitle>
          <Badge variant={rateBadgeVariant} className="text-xs">
            {stats.hallucinationRate}% event rate
          </Badge>
        </div>
        <CardDescription>
          Tracks embedding coverage, URL strips, zero-knowledge responses, and low-confidence retrievals
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">

        {/* Embedding Health Panel */}
        {embeddingHealth && embeddingHealth.totalRows > 0 && (
        <div className={`rounded-lg border p-4 space-y-3 ${
            embeddingHealth.status === 'healthy' ? 'border-border bg-secondary/30' :
            embeddingHealth.status === 'degraded' ? 'border-border bg-muted/50' :
            'border-destructive/40 bg-destructive/5'
          }`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-muted-foreground" />
                <p className="text-sm font-medium">Embedding Coverage</p>
              </div>
              <div className="flex items-center gap-2">
                {embeddingStatusIcon}
                <span className="text-xs text-muted-foreground">{embeddingStatusLabel}</span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-1 bg-muted rounded-full h-2.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${
                    embeddingHealth.status === 'healthy' ? 'bg-green-500' :
                    embeddingHealth.status === 'degraded' ? 'bg-yellow-500' : 'bg-destructive'
                  }`}
                  style={{ width: `${embeddingHealth.coverage}%` }}
                />
              </div>
              <span className="text-sm font-semibold tabular-nums w-12 text-right">
                {embeddingHealth.coverage}%
              </span>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {embeddingHealth.embeddedRows.toLocaleString()} / {embeddingHealth.totalRows.toLocaleString()} product rows embedded
              </p>
              {embeddingHealth.status !== 'healthy' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBackfillEmbeddings}
                  disabled={backfilling}
                  className="h-7 text-xs gap-1.5"
                >
                  <RefreshCw className={`w-3 h-3 ${backfilling ? 'animate-spin' : ''}`} />
                  {backfilling ? 'Generating…' : 'Generate Embeddings'}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Hallucination Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-lg border bg-card p-4 space-y-1">
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Total Events</p>
            <p className={`text-2xl font-bold ${stats.totalEvents > 0 ? "text-destructive" : "text-foreground"}`}>
              {stats.totalEvents}
            </p>
            <p className="text-xs text-muted-foreground">last 30 days</p>
          </div>
          <div className="rounded-lg border bg-card p-4 space-y-1">
            <div className="flex items-center gap-1.5">
              <Link2Off className="w-3.5 h-3.5 text-destructive" />
              <p className="text-xs text-muted-foreground uppercase tracking-wide">URLs Stripped</p>
            </div>
            <p className="text-2xl font-bold">{stats.urlStripped}</p>
            <p className="text-xs text-muted-foreground">hallucinated links removed</p>
          </div>
          <div className="rounded-lg border bg-card p-4 space-y-1">
            <div className="flex items-center gap-1.5">
              <SearchX className="w-3.5 h-3.5 text-muted-foreground" />
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Zero RAG</p>
            </div>
            <p className="text-2xl font-bold">{stats.zeroRag}</p>
            <p className="text-xs text-muted-foreground">no knowledge retrieved</p>
          </div>
          <div className="rounded-lg border bg-card p-4 space-y-1">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-muted-foreground" />
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Low Confidence</p>
            </div>
            <p className="text-2xl font-bold">{stats.lowConfidence}</p>
            <p className="text-xs text-muted-foreground">similarity &lt; 40%</p>
          </div>
        </div>

        {stats.totalEvents > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">Event breakdown</p>
            <div className="space-y-2">
              {[
                { label: "URL Stripped", value: stats.urlStripped, color: "bg-destructive" },
                { label: "Zero RAG", value: stats.zeroRag, color: "bg-primary" },
                { label: "Low Confidence", value: stats.lowConfidence, color: "bg-muted-foreground" },
              ].map(({ label, value, color }) => (
                <div key={label} className="flex items-center gap-3">
                  <p className="text-xs text-muted-foreground w-28 shrink-0">{label}</p>
                  <div className="flex-1 bg-muted rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${color} transition-all duration-500`}
                      style={{ width: `${stats.totalEvents > 0 ? Math.round((value / stats.totalEvents) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="text-xs text-muted-foreground w-8 text-right">{value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {stats.totalEvents === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
            <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 text-secondary-foreground" />
            </div>
            <p className="text-sm font-medium text-foreground">No hallucination events detected</p>
            <p className="text-xs text-muted-foreground">All AI responses passed URL validation and RAG quality checks in the last 30 days.</p>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Embeddings enable semantic search — without them the system falls back to keyword-only matching. Click "Generate Embeddings" to repair missing coverage.
        </p>
      </CardContent>
    </Card>
  );
}
