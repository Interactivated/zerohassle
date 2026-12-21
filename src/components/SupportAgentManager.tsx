import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { usePlanFeatures } from "@/hooks/usePlanFeatures";
import { Loader2, Trash2, UserPlus, Mail, Lock } from "lucide-react";
import { UpgradePrompt, useUpgradePrompt } from "@/components/UpgradePrompt";

interface SupportAgent {
  id: string;
  user_id: string;
  name: string;
  email: string;
  created_at: string;
}

interface SupportAgentManagerProps {
  widgetId: string;
  widgetDomain?: string;
}

export const SupportAgentManager = ({ widgetId, widgetDomain }: SupportAgentManagerProps) => {
  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentEmail, setNewAgentEmail] = useState("");
  const { toast } = useToast();
  const { planFeatures } = usePlanFeatures();
  const { isOpen: upgradeOpen, feature: upgradeFeature, showUpgradePrompt, closeUpgradePrompt } = useUpgradePrompt();

  useEffect(() => {
    fetchAgents();
  }, [widgetId]);

  const fetchAgents = async () => {
    try {
      const { data, error } = await supabase
        .from('support_agents')
        .select('*')
        .eq('widget_id', widgetId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setAgents(data || []);
    } catch (error) {
      console.error('Error fetching support agents:', error);
      toast({
        title: "Error",
        description: "Failed to load support agents",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAddAgent = async () => {
    // Check if plan allows support agents
    if (!planFeatures.has_advanced_support) {
      showUpgradePrompt('support-agents');
      return;
    }

    if (!newAgentName.trim() || !newAgentEmail.trim()) {
      toast({
        title: "Error",
        description: "Please enter both name and email",
        variant: "destructive",
      });
      return;
    }

    // Check limit
    if (agents.length >= 5) {
      toast({
        title: "Limit Reached",
        description: "You can add up to 5 support agents per widget",
        variant: "destructive",
      });
      return;
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newAgentEmail)) {
      toast({
        title: "Error",
        description: "Please enter a valid email address",
        variant: "destructive",
      });
      return;
    }

    setAdding(true);
    try {
      // Get current session for auth header
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      // Call edge function to create user and send invitation
      const { data, error } = await supabase.functions.invoke('send-agent-invitation', {
        body: {
          agentName: newAgentName.trim(),
          agentEmail: newAgentEmail.trim().toLowerCase(),
          widgetId,
          widgetDomain: widgetDomain || 'your website',
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast({
        title: "Success",
        description: data?.message || `${newAgentName} has been added as a support agent`,
      });

      setNewAgentName("");
      setNewAgentEmail("");
      fetchAgents();
    } catch (error) {
      console.error('Error adding support agent:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to add support agent"),
        variant: "destructive",
      });
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteAgent = async (agentId: string, agentName: string) => {
    if (!confirm(`Are you sure you want to remove ${agentName} from support agents?`)) return;

    try {
      const { error } = await supabase
        .from('support_agents')
        .delete()
        .eq('id', agentId);

      if (error) throw error;

      toast({
        title: "Success",
        description: `${agentName} has been removed`,
      });

      fetchAgents();
    } catch (error) {
      console.error('Error deleting support agent:', error);
      toast({
        title: "Error",
        description: "Failed to remove support agent",
        variant: "destructive",
      });
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Support Team</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Support Team</CardTitle>
        <CardDescription>
          Manage support agents who can respond to customer chats ({agents.length}/5 agents)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Plan upgrade notice */}
        {!planFeatures.has_advanced_support && (
          <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg space-y-2">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400 flex items-center gap-2">
              <Lock className="w-4 h-4" />
              Plus Plan Required
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-300">
              Support agents are available on the Plus plan. Upgrade to invite team members to help manage customer conversations.
            </p>
          </div>
        )}

        {/* Add new agent form */}
        <div className="space-y-3 p-4 bg-muted/50 rounded-lg">
          <div className="space-y-2">
            <Label htmlFor="agent-name">Agent Name</Label>
            <Input
              id="agent-name"
              placeholder="John Doe"
              value={newAgentName}
              onChange={(e) => setNewAgentName(e.target.value)}
              disabled={adding || agents.length >= 5 || !planFeatures.has_advanced_support}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="agent-email">Agent Email</Label>
            <Input
              id="agent-email"
              type="email"
              placeholder="john@example.com"
              value={newAgentEmail}
              onChange={(e) => setNewAgentEmail(e.target.value)}
              disabled={adding || agents.length >= 5 || !planFeatures.has_advanced_support}
            />
          </div>
          <Button
            onClick={handleAddAgent}
            disabled={adding || agents.length >= 5 || !newAgentName.trim() || !newAgentEmail.trim()}
            className="w-full"
          >
            {adding ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Sending Invitation...
              </>
            ) : !planFeatures.has_advanced_support ? (
              <>
                <Lock className="w-4 h-4 mr-2" />
                Upgrade to Add Agents
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4 mr-2" />
                Add Support Agent
              </>
            )}
          </Button>
          {agents.length >= 5 && planFeatures.has_advanced_support && (
            <p className="text-sm text-muted-foreground text-center">
              Maximum number of support agents reached
            </p>
          )}
        </div>

        <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg space-y-2">
          <p className="text-sm font-medium text-blue-700 dark:text-blue-400 flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Invitation Email
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-300">
            When you add a new support agent, they will receive an email with their login credentials and a direct link to the support desk. They will only have access to respond to customer chats and tickets - not widget settings.
          </p>
        </div>

        {/* List of agents */}
        {agents.length > 0 ? (
          <div className="space-y-2">
            <Label>Current Support Agents</Label>
            <div className="space-y-2">
              {agents.map((agent) => (
                <div
                  key={agent.id}
                  className="flex items-center justify-between p-3 bg-muted/30 rounded-lg"
                >
                  <div className="flex-1">
                    <p className="font-medium">{agent.name}</p>
                    <p className="text-sm text-muted-foreground">{agent.email}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDeleteAgent(agent.id, agent.name)}
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-4">
            No support agents added yet. Add your first agent above.
          </p>
        )}
      </CardContent>

      <UpgradePrompt
        isOpen={upgradeOpen}
        onClose={closeUpgradePrompt}
        feature={upgradeFeature}
        currentPlan={planFeatures.plan_type as 'free' | 'trial' | 'pro' | 'plus'}
      />
    </Card>
  );
};
