import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";
import { Trash2, XCircle, AlertTriangle, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface DeletionRequest {
  id: string;
  scheduled_deletion_at: string;
  status: string | null;
}

export const DeletionRequestSection = () => {
  const { toast } = useToast();
  const [pendingDeletion, setPendingDeletion] = useState<DeletionRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    checkPendingDeletion();
  }, []);

  const checkPendingDeletion = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data } = await supabase
        .from('deletion_requests')
        .select('*')
        .eq('user_id', session.user.id)
        .eq('status', 'pending')
        .single();

      setPendingDeletion(data);
    } catch {
      // No pending deletion found
    } finally {
      setLoading(false);
    }
  };

  const scheduleDeletion = async () => {
    setActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in", variant: "destructive" });
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-user-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: 'schedule' }),
        }
      );

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.error || 'Failed to schedule deletion');
      }

      toast({ 
        title: "Deletion Scheduled", 
        description: `Your account will be deleted on ${new Date(result.scheduledFor).toLocaleDateString()}. You can cancel anytime before then.` 
      });
      
      checkPendingDeletion();
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setActionLoading(false);
    }
  };

  const cancelDeletion = async () => {
    setActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in", variant: "destructive" });
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-user-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: 'cancel' }),
        }
      );

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.error || 'Failed to cancel deletion');
      }

      toast({ 
        title: "Deletion Cancelled", 
        description: "Your account deletion request has been cancelled." 
      });
      
      setPendingDeletion(null);
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setActionLoading(false);
    }
  };

  const deleteImmediately = async () => {
    setActionLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({ title: "Error", description: "You must be logged in", variant: "destructive" });
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-user-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: 'delete', confirm: true }),
        }
      );

      const result = await response.json();
      
      if (!response.ok) {
        throw new Error(result.error || 'Failed to delete account');
      }

      toast({ 
        title: "Account Deleted", 
        description: "Your account and all data have been permanently deleted." 
      });
      
      // Sign out and redirect
      await supabase.auth.signOut();
      window.location.href = '/';
    } catch (error) {
      toast({ title: "Error", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <div className="text-sm text-muted-foreground text-center">Loading...</div>;
  }

  const daysRemaining = pendingDeletion 
    ? Math.max(0, Math.ceil((new Date(pendingDeletion.scheduled_deletion_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : 0;

  if (pendingDeletion) {
    return (
      <div className="space-y-3">
        <Alert variant="destructive" className="border-destructive/50 bg-destructive/10">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-sm">
            <strong>Account deletion scheduled</strong>
            <br />
            Your account will be permanently deleted on{" "}
            <strong>{new Date(pendingDeletion.scheduled_deletion_at).toLocaleDateString()}</strong>{" "}
            ({daysRemaining} days remaining).
          </AlertDescription>
        </Alert>
        
        <Button 
          onClick={cancelDeletion}
          disabled={actionLoading}
          variant="outline" 
          size="sm"
          className="w-full gap-2 border-primary text-primary hover:bg-primary hover:text-primary-foreground"
        >
          <XCircle className="w-4 h-4" />
          {actionLoading ? "Cancelling..." : "Cancel Deletion"}
        </Button>
        <p className="text-xs text-muted-foreground text-center">
          Keep your account and all data
        </p>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button 
              variant="ghost" 
              size="sm"
              className="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
            >
              Delete immediately instead
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This will immediately and permanently delete your account and all associated data. 
                This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={deleteImmediately}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Yes, delete everything now
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button 
            variant="destructive" 
            size="sm"
            className="w-full gap-2"
          >
            <Trash2 className="w-4 h-4" />
            Delete My Account
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-muted-foreground" />
              Schedule Account Deletion
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                For your protection, account deletion includes a <strong>30-day grace period</strong>. 
                During this time, you can cancel the deletion request and keep your account.
              </p>
              <p>
                After 30 days, your account and all associated data will be permanently deleted.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={scheduleDeletion}
              disabled={actionLoading}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {actionLoading ? "Scheduling..." : "Schedule Deletion (30 days)"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p className="text-xs text-muted-foreground text-center">
        30-day grace period with cancellation option
      </p>
    </div>
  );
};