import { useState } from "react";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { 
  Brain, 
  TrendingUp, 
  MessageCircle, 
  Target, 
  BarChart3,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Copy,
  Download
} from "lucide-react";
import ReactMarkdown from "react-markdown";

interface ChatAnalyticsProps {
  selectedConversationIds: string[];
  allConversations?: { id: string }[];
}

export function ChatAnalytics({ selectedConversationIds, allConversations }: ChatAnalyticsProps) {
  const [analysisType, setAnalysisType] = useState<string | null>(null);
  const [customQuery, setCustomQuery] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();

  const runAnalysis = async (type: string) => {
    const conversationIds = type === 'all' && allConversations 
      ? allConversations.map(c => c.id)
      : selectedConversationIds;

    if (conversationIds.length === 0) {
      toast({
        title: "No Conversations Selected",
        description: "Please select at least one conversation to analyze",
        variant: "destructive",
      });
      return;
    }

    if (type === 'custom' && !customQuery.trim()) {
      toast({
        title: "Query Required",
        description: "Please enter a custom query",
        variant: "destructive",
      });
      return;
    }

    setAnalyzing(true);
    setAnalysisType(type);
    setAnalysis("");

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        throw new Error('Not authenticated');
      }

      const { data, error } = await supabase.functions.invoke('chat-analytics', {
        body: {
          conversationIds,
          analysisType: type === 'all' ? 'analytics' : type,
          customQuery: customQuery.trim()
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (error) throw error;

      setAnalysis(data.analysis);
      setExpanded(true);

      toast({
        title: "Analysis Complete",
        description: `Analyzed ${data.conversationCount} conversation(s) with ${data.messageCount} messages`,
      });
    } catch (error) {
      console.error('Analysis error:', error);
      toast({
        title: "Analysis Failed",
        description: getErrorMessage(error, "Failed to run analysis"),
        variant: "destructive",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader 
        className="cursor-pointer select-none"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain className="w-5 h-5 text-purple-500" />
            <CardTitle>AI-Powered Chat Analytics</CardTitle>
          </div>
          <Button variant="ghost" size="icon">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </Button>
        </div>
        <CardDescription>
          {selectedConversationIds.length > 0 
            ? `${selectedConversationIds.length} conversation(s) selected for analysis`
            : "Select conversations below to analyze"}
        </CardDescription>
      </CardHeader>
      
      {expanded && (
        <CardContent>
          {selectedConversationIds.length === 0 && (
            <div className="mb-4 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs sm:text-sm text-muted-foreground">
              Tick one or more conversations in the list below to enable <strong>Sentiment</strong>, <strong>Most Asked</strong>, <strong>Commonalities</strong>, <strong>Analytics</strong> and <strong>Custom</strong> analysis — or use <strong>Analyze All</strong> to analyze every currently listed conversation.
            </div>
          )}
          <TooltipProvider>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
            {([
              { type: 'sentiment', icon: <TrendingUp className="w-5 h-5 text-blue-500" />, title: 'Sentiment Analysis', desc: 'Analyze customer emotions' },
              { type: 'most_asked', icon: <MessageCircle className="w-5 h-5 text-green-500" />, title: 'Most Asked', desc: 'Top questions & topics' },
              { type: 'commonalities', icon: <Target className="w-5 h-5 text-orange-500" />, title: 'Commonalities', desc: 'Find patterns & trends' },
              { type: 'analytics', icon: <BarChart3 className="w-5 h-5 text-purple-500" />, title: 'Analytics', desc: 'Comprehensive insights' },
            ] as const).map(({ type, icon, title, desc }) => {
              const isDisabled = analyzing || selectedConversationIds.length === 0;
              const btn = (
                <Button
                  variant="outline"
                  className="h-auto py-4 flex flex-col items-center gap-2 w-full"
                  onClick={() => runAnalysis(type)}
                  disabled={isDisabled}
                >
                  {icon}
                  <span className="font-semibold">{title}</span>
                  <span className="text-xs text-muted-foreground">{desc}</span>
                </Button>
              );
              return selectedConversationIds.length === 0 ? (
                <Tooltip key={type}>
                  <TooltipTrigger asChild><span className="inline-block w-full">{btn}</span></TooltipTrigger>
                  <TooltipContent>Tick at least one conversation below to enable</TooltipContent>
                </Tooltip>
              ) : (
                <span key={type} className="inline-block w-full">{btn}</span>
              );
            })}

            {allConversations && (
              <Button
                variant="outline"
                className="h-auto py-4 flex flex-col items-center gap-2"
                onClick={() => runAnalysis('all')}
                disabled={analyzing || allConversations.length === 0}
              >
                <Sparkles className="w-5 h-5 text-yellow-500" />
                <span className="font-semibold">Analyze All</span>
                <span className="text-xs text-muted-foreground">
                  {allConversations.length > 0
                    ? `${allConversations.length} listed conversation${allConversations.length === 1 ? '' : 's'}`
                    : 'No conversations in current view'}
                </span>
              </Button>
            )}
          </div>
          </TooltipProvider>



          <div className="border rounded-lg p-4 bg-muted/30">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-purple-500" />
              <span className="font-semibold">Custom Query</span>
            </div>
            <Textarea
              placeholder="Ask a custom question about the selected conversations... (e.g., 'What are the main product complaints?' or 'Identify improvement opportunities')"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              className="mb-3 min-h-[80px]"
              disabled={analyzing}
            />
            <Button
              onClick={() => runAnalysis('custom')}
              disabled={analyzing || selectedConversationIds.length === 0 || !customQuery.trim()}
              className="w-full"
            >
              <Brain className="w-4 h-4 mr-2" />
              Run Custom Analysis
            </Button>
          </div>

          {analyzing && (
            <div className="mt-6 text-center py-8">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary mb-3"></div>
              <p className="text-sm text-muted-foreground">Analyzing conversations with AI...</p>
            </div>
          )}

          {analysis && !analyzing && (
            <div className="mt-6 border rounded-lg overflow-hidden bg-purple-50 dark:bg-purple-950/20">
              <div className="flex items-center justify-between gap-2 p-4 pb-3 border-b bg-purple-100/50 dark:bg-purple-900/20 flex-wrap">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200">
                    {analysisType === 'sentiment' && 'Sentiment Analysis'}
                    {analysisType === 'most_asked' && 'Most Asked Questions'}
                    {analysisType === 'commonalities' && 'Commonalities'}
                    {analysisType === 'analytics' && 'Analytics'}
                    {analysisType === 'custom' && 'Custom Analysis'}
                    {analysisType === 'all' && 'Full Analysis'}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {selectedConversationIds.length} conversation(s)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(analysis);
                        toast({ title: "Copied", description: "Analysis copied to clipboard" });
                      } catch {
                        toast({ title: "Copy failed", description: "Could not copy to clipboard", variant: "destructive" });
                      }
                    }}
                  >
                    <Copy className="w-3.5 h-3.5 mr-1.5" />
                    Copy
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const labels: Record<string, string> = {
                        sentiment: 'Sentiment Analysis',
                        most_asked: 'Most Asked Questions',
                        commonalities: 'Commonalities',
                        analytics: 'Analytics',
                        custom: 'Custom Analysis',
                        all: 'Full Analysis',
                      };
                      const label = labels[analysisType || ''] || 'Analysis';
                      const ts = new Date().toISOString();
                      const header = `# ${label}\n\nGenerated: ${ts}\nConversations analyzed: ${selectedConversationIds.length}\n\n---\n\n`;
                      const blob = new Blob([header + analysis], { type: 'text/markdown;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `chat-analysis-${analysisType || 'result'}-${ts.replace(/[:.]/g, '-')}.md`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                      toast({ title: "Exported", description: "Analysis downloaded as Markdown" });
                    }}
                  >
                    <Download className="w-3.5 h-3.5 mr-1.5" />
                    Export
                  </Button>
                </div>
              </div>
              <ScrollArea className="h-[400px]">
                <div className="p-4 prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown>{analysis}</ReactMarkdown>
                </div>
              </ScrollArea>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
