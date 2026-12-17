import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";

export const SupportNotificationBadge = () => {
  const [pendingCount, setPendingCount] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    fetchPendingCount();

    // Subscribe to realtime updates
    const channel = supabase
      .channel('support-notifications')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'support_sessions'
        },
        () => {
          fetchPendingCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchPendingCount = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // Get user's widgets
    const { data: userWidgets } = await supabase
      .from("widget_configurations")
      .select("id")
      .eq("owner_user_id", user.id);

    if (!userWidgets || userWidgets.length === 0) return;

    const widgetIds = userWidgets.map(w => w.id);

    // Count pending support sessions
    const { count } = await supabase
      .from("support_sessions")
      .select("*", { count: 'exact', head: true })
      .in("widget_id", widgetIds)
      .eq("status", "pending");

    setPendingCount(count || 0);
  };

  if (pendingCount === 0) return null;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="relative"
      onClick={() => navigate('/support-dashboard')}
    >
      <Bell className="h-5 w-5" />
      <Badge 
        variant="destructive" 
        className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-xs animate-pulse"
      >
        {pendingCount > 9 ? '9+' : pendingCount}
      </Badge>
    </Button>
  );
};
