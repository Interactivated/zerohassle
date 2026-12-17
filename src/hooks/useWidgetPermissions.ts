import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface WidgetUserPermission {
  id: string;
  widget_id: string;
  user_id: string;
  can_view_chat_logs: boolean;
  can_join_live_chat: boolean;
  can_view_tickets: boolean;
  can_manage_tickets: boolean;
  can_view_analytics: boolean;
  can_edit_widget_settings: boolean;
  created_at: string;
  updated_at: string;
}

export interface PermissionState {
  permissions: WidgetUserPermission[];
  isLoading: boolean;
  error: string | null;
  fetchPermissions: () => Promise<void>;
  updatePermission: (userId: string, permission: Partial<WidgetUserPermission>) => Promise<boolean>;
  createDefaultPermissions: (userId: string) => Promise<boolean>;
  deletePermissions: (userId: string) => Promise<boolean>;
}

export const useWidgetPermissions = (widgetId: string): PermissionState => {
  const [permissions, setPermissions] = useState<WidgetUserPermission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPermissions = useCallback(async () => {
    if (!widgetId) {
      setPermissions([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const { data, error: fetchError } = await supabase
        .from('widget_user_permissions')
        .select('*')
        .eq('widget_id', widgetId);

      if (fetchError) throw fetchError;

      setPermissions(data || []);
    } catch (err) {
      console.error('[useWidgetPermissions] Error fetching permissions:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch permissions');
      setPermissions([]);
    } finally {
      setIsLoading(false);
    }
  }, [widgetId]);

  const updatePermission = useCallback(async (
    userId: string,
    permissionUpdate: Partial<WidgetUserPermission>
  ): Promise<boolean> => {
    try {
      const { error: updateError } = await supabase
        .from('widget_user_permissions')
        .update({
          ...permissionUpdate,
          updated_at: new Date().toISOString()
        })
        .eq('widget_id', widgetId)
        .eq('user_id', userId);

      if (updateError) throw updateError;

      // Refresh permissions
      await fetchPermissions();
      return true;
    } catch (err) {
      console.error('[useWidgetPermissions] Error updating permission:', err);
      setError(err instanceof Error ? err.message : 'Failed to update permission');
      return false;
    }
  }, [widgetId, fetchPermissions]);

  const createDefaultPermissions = useCallback(async (userId: string): Promise<boolean> => {
    try {
      const { error: insertError } = await supabase
        .from('widget_user_permissions')
        .insert({
          widget_id: widgetId,
          user_id: userId,
          can_view_chat_logs: true,
          can_join_live_chat: true,
          can_view_tickets: true,
          can_manage_tickets: false,
          can_view_analytics: false,
          can_edit_widget_settings: false
        });

      if (insertError) throw insertError;

      await fetchPermissions();
      return true;
    } catch (err) {
      console.error('[useWidgetPermissions] Error creating permissions:', err);
      setError(err instanceof Error ? err.message : 'Failed to create permissions');
      return false;
    }
  }, [widgetId, fetchPermissions]);

  const deletePermissions = useCallback(async (userId: string): Promise<boolean> => {
    try {
      const { error: deleteError } = await supabase
        .from('widget_user_permissions')
        .delete()
        .eq('widget_id', widgetId)
        .eq('user_id', userId);

      if (deleteError) throw deleteError;

      await fetchPermissions();
      return true;
    } catch (err) {
      console.error('[useWidgetPermissions] Error deleting permissions:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete permissions');
      return false;
    }
  }, [widgetId, fetchPermissions]);

  useEffect(() => {
    fetchPermissions();
  }, [fetchPermissions]);

  return {
    permissions,
    isLoading,
    error,
    fetchPermissions,
    updatePermission,
    createDefaultPermissions,
    deletePermissions
  };
};

// Permission labels for display
export const PERMISSION_LABELS: Record<string, { label: string; description: string }> = {
  can_view_chat_logs: {
    label: "View Chat Logs",
    description: "Access conversation history"
  },
  can_join_live_chat: {
    label: "Join Live Chat",
    description: "Participate in real-time support sessions"
  },
  can_view_tickets: {
    label: "View Tickets",
    description: "See support tickets"
  },
  can_manage_tickets: {
    label: "Manage Tickets",
    description: "Create, update, and resolve tickets"
  },
  can_view_analytics: {
    label: "View Analytics",
    description: "Access widget performance metrics"
  },
  can_edit_widget_settings: {
    label: "Edit Widget Settings",
    description: "Modify widget configuration"
  }
};
