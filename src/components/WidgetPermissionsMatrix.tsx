import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ChevronDown, Loader2, Shield, UserCheck } from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useWidgetPermissions, PERMISSION_LABELS, WidgetUserPermission } from "@/hooks/useWidgetPermissions";

interface AssignedUser {
  user_id: string;
  email?: string;
  name?: string;
}

interface WidgetPermissionsMatrixProps {
  widgetId: string;
}

export function WidgetPermissionsMatrix({ widgetId }: WidgetPermissionsMatrixProps) {
  const { toast } = useToast();
  const { permissions, isLoading, fetchPermissions, updatePermission, createDefaultPermissions } = useWidgetPermissions(widgetId);
  const [assignedUsers, setAssignedUsers] = useState<AssignedUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [updatingPermission, setUpdatingPermission] = useState<string | null>(null);

  // Fetch assigned users (from user_widget_assignments and support_agents)
  useEffect(() => {
    const fetchAssignedUsers = async () => {
      if (!widgetId) return;
      
      setLoadingUsers(true);
      try {
        // Fetch users from user_widget_assignments
        const { data: assignments, error: assignError } = await supabase
          .from('user_widget_assignments')
          .select('user_id')
          .eq('widget_id', widgetId);

        if (assignError) throw assignError;

        // Fetch support agents
        const { data: agents, error: agentError } = await supabase
          .from('support_agents')
          .select('user_id, name')
          .eq('widget_id', widgetId);

        if (agentError) throw agentError;

        // Build a name map from agents
        const agentNameMap = new Map<string, string>();
        agents?.forEach(a => agentNameMap.set(a.user_id, a.name));

        // Combine and dedupe users
        const userIds = new Set<string>();
        assignments?.forEach(a => userIds.add(a.user_id));
        agents?.forEach(a => userIds.add(a.user_id));

        // Fetch emails for users
        if (userIds.size > 0) {
          const { data: emailData } = await supabase.functions.invoke('get-user-emails-batch', {
            body: { userIds: Array.from(userIds), widgetId }
          });

          const usersWithEmails = Array.from(userIds).map(userId => ({
            user_id: userId,
            email: emailData?.emails?.[userId] || 'Unknown',
            name: agentNameMap.get(userId) || (emailData?.emails?.[userId]?.split('@')[0]) || 'User'
          }));

          setAssignedUsers(usersWithEmails);

          // Create default permissions for users that don't have any
          const existingUserIds = new Set(permissions.map(p => p.user_id));
          for (const userId of userIds) {
            if (!existingUserIds.has(userId)) {
              await createDefaultPermissions(userId);
            }
          }
        } else {
          setAssignedUsers([]);
        }
      } catch (err) {
        console.error('[WidgetPermissionsMatrix] Error fetching users:', err);
      } finally {
        setLoadingUsers(false);
      }
    };

    fetchAssignedUsers();
  }, [widgetId, permissions.length, createDefaultPermissions]);

  const handlePermissionToggle = async (userId: string, permissionKey: string, currentValue: boolean) => {
    setUpdatingPermission(`${userId}-${permissionKey}`);
    
    const success = await updatePermission(userId, { [permissionKey]: !currentValue });
    
    if (success) {
      toast({
        title: "Permission Updated",
        description: "User permissions have been updated successfully.",
      });
    } else {
      toast({
        title: "Error",
        description: "Failed to update permission. Please try again.",
        variant: "destructive",
      });
    }
    
    setUpdatingPermission(null);
  };

  const getUserPermissions = (userId: string): WidgetUserPermission | undefined => {
    return permissions.find(p => p.user_id === userId);
  };

  const permissionKeys = [
    'can_view_chat_logs',
    'can_join_live_chat', 
    'can_view_tickets',
    'can_manage_tickets',
    'can_view_analytics',
    'can_edit_widget_settings'
  ] as const;

  if (isLoading || loadingUsers) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5" />
            User Permissions
          </CardTitle>
          <CardDescription>Configure what actions assigned users can perform</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  if (assignedUsers.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5" />
            User Permissions
          </CardTitle>
          <CardDescription>Configure what actions assigned users can perform</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-muted-foreground">
            <UserCheck className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>No users are assigned to this widget yet.</p>
            <p className="text-sm mt-2">Assign users using the Support Team section above.</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Shield className="w-5 h-5" />
          User Permissions
        </CardTitle>
        <CardDescription>Configure what actions assigned users can perform</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-6">
          {assignedUsers.map((user) => {
            const userPerms = getUserPermissions(user.user_id);
            
            return (
              <Collapsible key={user.user_id} defaultOpen={false} className="border rounded-lg">
                <CollapsibleTrigger className="flex items-center justify-between w-full p-4 hover:bg-muted/50 transition-colors rounded-lg group">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                      <UserCheck className="w-4 h-4 text-primary" />
                    </div>
                    <div className="text-left">
                      <p className="font-medium">{user.name || 'User'}</p>
                      <p className="text-xs text-muted-foreground">{user.email}</p>
                    </div>
                  </div>
                  <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="px-4 pb-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {permissionKeys.map((key) => {
                        const permInfo = PERMISSION_LABELS[key];
                        const isEnabled = userPerms?.[key] ?? false;
                        const isUpdating = updatingPermission === `${user.user_id}-${key}`;
                        
                        return (
                          <div 
                            key={key} 
                            className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                          >
                            <div className="flex-1 mr-3">
                              <Label className="text-sm font-medium">{permInfo.label}</Label>
                              <p className="text-xs text-muted-foreground">{permInfo.description}</p>
                            </div>
                            <div className="flex items-center">
                              {isUpdating ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Switch
                                  checked={isEnabled}
                                  onCheckedChange={() => handlePermissionToggle(user.user_id, key, isEnabled)}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
        
        <div className="mt-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-lg">
          <p className="text-sm font-medium text-blue-700 dark:text-blue-400 mb-2">
            Permission Guidelines:
          </p>
          <ul className="text-xs text-blue-600 dark:text-blue-300 space-y-1 ml-4">
            <li>• <strong>View Chat Logs</strong> - Allows access to conversation history</li>
            <li>• <strong>Join Live Chat</strong> - Required to participate in real-time support</li>
            <li>• <strong>View/Manage Tickets</strong> - Control access to support ticket system</li>
            <li>• <strong>View Analytics</strong> - Show performance metrics and insights</li>
            <li>• <strong>Edit Widget Settings</strong> - Allows modification of widget configuration</li>
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
