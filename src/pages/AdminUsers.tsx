import React, { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Shield, Users, ChevronDown, ChevronUp, Save, Mail, KeyRound, UserPlus, ArrowLeft, MessageSquare, Trash2, Loader2, Search, X, Filter, Link2, Unlink, LogOut, Activity, Settings, Menu, MoreVertical } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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

interface UserSubscription {
  user_id: string;
  email: string;
  plan_type: string;
  widget_limit: number;
  created_at: string;
  trial_ends_at: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  updated_at: string;
}

// Helper to determine display plan type (shows "trial" only if user is genuinely on trial)
// Trial criteria: free plan + no stripe subscription + trial_ends_at is in the future
const getDisplayPlanType = (user: UserSubscription): string => {
  // Only show trial badge for users who are actually on trial:
  // - Must be on free plan (not upgraded to pro/plus)
  // - Must NOT have a Stripe subscription (hasn't paid)
  // - Trial end date must be in the future
  if (
    user.plan_type === 'free' &&
    !user.stripe_subscription_id &&
    user.trial_ends_at
  ) {
    const trialEnd = new Date(user.trial_ends_at);
    const now = new Date();
    if (trialEnd > now) {
      return 'trial';
    }
  }
  return user.plan_type;
};

// Helper to calculate days remaining in trial
const getTrialDaysRemaining = (user: UserSubscription): number | null => {
  if (!user.trial_ends_at) return null;
  const trialEnd = new Date(user.trial_ends_at);
  const now = new Date();
  if (trialEnd <= now) return null;
  const diffMs = trialEnd.getTime() - now.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
};

interface WidgetConfig {
  id: string;
  widget_title: string | null;
  domain: string;
  enabled: boolean;
}

interface AllWidget {
  id: string;
  widget_title: string | null;
  domain: string;
  owner_user_id: string | null;
}

interface WidgetAssignment {
  id: string;
  user_id: string;
  widget_id: string;
  assigned_at: string;
  widget?: AllWidget;
}

export default function AdminUsers() {
  const navigate = useNavigate();
  const [users, setUsers] = useState<UserSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedUsers, setExpandedUsers] = useState<Set<string>>(new Set());
  const [userWidgets, setUserWidgets] = useState<Record<string, WidgetConfig[]>>({});
  const [userAssignedWidgets, setUserAssignedWidgets] = useState<Record<string, WidgetAssignment[]>>({});
  const [editingWidgetLimit, setEditingWidgetLimit] = useState<string | null>(null);
  const [tempWidgetLimit, setTempWidgetLimit] = useState<string>("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [editingEmail, setEditingEmail] = useState<{ userId: string; email: string } | null>(null);
  const [editingPassword, setEditingPassword] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
  const [deletingUsers, setDeletingUsers] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [userToDelete, setUserToDelete] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [planFilter, setPlanFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("newest");
  
  // Widget assignment states
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [selectedUserForAssignment, setSelectedUserForAssignment] = useState<UserSubscription | null>(null);
  const [allWidgets, setAllWidgets] = useState<AllWidget[]>([]);
  const [userAssignments, setUserAssignments] = useState<WidgetAssignment[]>([]);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [selectedWidgetToAssign, setSelectedWidgetToAssign] = useState<string>("");
  const [assigningWidget, setAssigningWidget] = useState(false);
  
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      
      // Get all subscriptions
      const { data: subscriptions, error: subsError } = await supabase
        .from('subscriptions')
        .select('user_id, plan_type, widget_limit, created_at, trial_ends_at, stripe_subscription_id, current_period_end, updated_at')
        .order('created_at', { ascending: false });

      if (subsError) throw subsError;

      if (!subscriptions || subscriptions.length === 0) {
        setUsers([]);
        return;
      }

      // Batch fetch all user emails in a single call
      const userIds = subscriptions.map(sub => sub.user_id);
      const { data: emailData, error: emailError } = await supabase.functions.invoke('get-user-emails-batch', {
        body: { userIds }
      });

      if (emailError) {
        console.error('Error fetching emails:', emailError);
      }

      const emailMap = emailData?.emails || {};

      // Map emails to subscriptions
      const usersWithEmails = subscriptions.map(sub => ({
        ...sub,
        email: emailMap[sub.user_id] || 'Unknown',
      }));

      setUsers(usersWithEmails);
    } catch (error) {
      console.error('Error fetching users:', error);
      toast({
        title: "Error",
        description: "Failed to load users",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const updateUserPlan = async (userId: string, newPlan: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase.rpc('admin_update_user_plan', {
        target_user_id: userId,
        new_plan_type: newPlan,
        admin_user_id: session.user.id
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "User plan updated successfully",
      });

      fetchUsers();
    } catch (error) {
      console.error('Error updating user plan:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to update user plan"),
        variant: "destructive",
      });
    }
  };

  const updateWidgetLimit = async (userId: string, newLimit: number) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase.rpc('admin_update_widget_limit', {
        target_user_id: userId,
        new_widget_limit: newLimit,
        admin_user_id: session.user.id
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Widget limit updated successfully",
      });

      setEditingWidgetLimit(null);
      fetchUsers();
    } catch (error) {
      console.error('Error updating widget limit:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to update widget limit"),
        variant: "destructive",
      });
    }
  };

  const fetchUserWidgets = async (userId: string) => {
    try {
      // Fetch owned widgets
      const { data: ownedWidgets, error: ownedError } = await supabase
        .from('widget_configurations')
        .select('id, widget_title, domain, enabled')
        .eq('owner_user_id', userId);

      if (ownedError) throw ownedError;

      setUserWidgets(prev => ({
        ...prev,
        [userId]: ownedWidgets || []
      }));

      // Fetch assigned widgets
      const { data: assignments, error: assignmentsError } = await supabase
        .from('user_widget_assignments')
        .select('id, user_id, widget_id, assigned_at')
        .eq('user_id', userId);

      if (assignmentsError) throw assignmentsError;

      // Fetch widget details for each assignment
      if (assignments && assignments.length > 0) {
        const widgetIds = assignments.map(a => a.widget_id);
        const { data: assignedWidgetDetails, error: detailsError } = await supabase
          .from('widget_configurations')
          .select('id, widget_title, domain, owner_user_id')
          .in('id', widgetIds);

        if (detailsError) throw detailsError;

        const assignmentsWithWidgets = assignments.map(assignment => ({
          ...assignment,
          widget: assignedWidgetDetails?.find(w => w.id === assignment.widget_id)
        }));

        setUserAssignedWidgets(prev => ({
          ...prev,
          [userId]: assignmentsWithWidgets
        }));
      } else {
        setUserAssignedWidgets(prev => ({
          ...prev,
          [userId]: []
        }));
      }
    } catch (error) {
      console.error('Error fetching user widgets:', error);
    }
  };

  const fetchAllWidgets = async () => {
    try {
      const { data, error } = await supabase
        .from('widget_configurations')
        .select('id, widget_title, domain, owner_user_id')
        .order('widget_title');

      if (error) throw error;
      setAllWidgets(data || []);
    } catch (error) {
      console.error('Error fetching widgets:', error);
    }
  };

  const fetchUserAssignments = async (userId: string) => {
    try {
      setLoadingAssignments(true);
      const { data, error } = await supabase
        .from('user_widget_assignments')
        .select(`
          id,
          user_id,
          widget_id,
          assigned_at
        `)
        .eq('user_id', userId);

      if (error) throw error;

      // Fetch widget details for each assignment
      const assignmentsWithWidgets = await Promise.all(
        (data || []).map(async (assignment) => {
          const widget = allWidgets.find(w => w.id === assignment.widget_id);
          return {
            ...assignment,
            widget: widget || undefined
          };
        })
      );

      setUserAssignments(assignmentsWithWidgets);
    } catch (error) {
      console.error('Error fetching user assignments:', error);
      toast({
        title: "Error",
        description: "Failed to load widget assignments",
        variant: "destructive",
      });
    } finally {
      setLoadingAssignments(false);
    }
  };

  const openAssignmentModal = async (user: UserSubscription) => {
    setSelectedUserForAssignment(user);
    setAssignmentModalOpen(true);
    if (allWidgets.length === 0) {
      await fetchAllWidgets();
    }
    fetchUserAssignments(user.user_id);
  };

  const assignWidgetToUser = async () => {
    if (!selectedUserForAssignment || !selectedWidgetToAssign) return;

    try {
      setAssigningWidget(true);
      
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase
        .from('user_widget_assignments')
        .insert({
          user_id: selectedUserForAssignment.user_id,
          widget_id: selectedWidgetToAssign,
          assigned_by: session.user.id
        });

      if (error) {
        if (error.code === '23505') {
          toast({
            title: "Already Assigned",
            description: "This user is already assigned to this widget",
            variant: "destructive",
          });
          return;
        }
        throw error;
      }

      toast({
        title: "Success",
        description: "Widget assigned successfully",
      });

      setSelectedWidgetToAssign("");
      fetchUserAssignments(selectedUserForAssignment.user_id);
      // Also refresh the expanded row data
      fetchUserWidgets(selectedUserForAssignment.user_id);
    } catch (error) {
      console.error('Error assigning widget:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to assign widget"),
        variant: "destructive",
      });
    } finally {
      setAssigningWidget(false);
    }
  };

  const removeWidgetAssignment = async (assignmentId: string) => {
    if (!selectedUserForAssignment) return;

    try {
      const { error } = await supabase
        .from('user_widget_assignments')
        .delete()
        .eq('id', assignmentId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Widget assignment removed",
      });

      fetchUserAssignments(selectedUserForAssignment.user_id);
      // Also refresh the expanded row data
      fetchUserWidgets(selectedUserForAssignment.user_id);
    } catch (error) {
      console.error('Error removing assignment:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to remove assignment"),
        variant: "destructive",
      });
    }
  };

  const getAvailableWidgetsForAssignment = () => {
    const assignedWidgetIds = new Set(userAssignments.map(a => a.widget_id));
    return allWidgets.filter(w => !assignedWidgetIds.has(w.id));
  };

  const toggleUserExpansion = (userId: string) => {
    const newExpanded = new Set(expandedUsers);
    if (newExpanded.has(userId)) {
      newExpanded.delete(userId);
    } else {
      newExpanded.add(userId);
      if (!userWidgets[userId]) {
        fetchUserWidgets(userId);
      }
    }
    setExpandedUsers(newExpanded);
  };

  const startEditingWidgetLimit = (userId: string, currentLimit: number) => {
    setEditingWidgetLimit(userId);
    setTempWidgetLimit(currentLimit === 9999 ? "9999" : currentLimit.toString());
  };

  const saveWidgetLimit = (userId: string) => {
    const newLimit = parseInt(tempWidgetLimit);
    if (isNaN(newLimit) || newLimit < 0) {
      toast({
        title: "Invalid Input",
        description: "Please enter a valid positive number",
        variant: "destructive",
      });
      return;
    }
    updateWidgetLimit(userId, newLimit);
  };

  const createNewUser = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { email: newUserEmail, password: newUserPassword }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: `User ${newUserEmail} created successfully`,
      });

      setNewUserEmail("");
      setNewUserPassword("");
      fetchUsers();
    } catch (error) {
      console.error('Error creating user:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to create user"),
        variant: "destructive",
      });
    }
  };

  const updateUserEmail = async () => {
    if (!editingEmail) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase.functions.invoke('admin-update-user-email', {
        body: { userId: editingEmail.userId, newEmail: editingEmail.email }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Email updated successfully",
      });

      setEditingEmail(null);
      fetchUsers();
    } catch (error) {
      console.error('Error updating email:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to update email"),
        variant: "destructive",
      });
    }
  };

  const updateUserPassword = async (userId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { error } = await supabase.functions.invoke('admin-update-user-password', {
        body: { userId, newPassword }
      });

      if (error) throw error;

      toast({
        title: "Success",
        description: "Password updated successfully",
      });

      setEditingPassword(null);
      setNewPassword("");
    } catch (error) {
      console.error('Error updating password:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to update password"),
        variant: "destructive",
      });
    }
  };

  const toggleUserSelection = (userId: string) => {
    const newSelected = new Set(selectedUsers);
    if (newSelected.has(userId)) {
      newSelected.delete(userId);
    } else {
      newSelected.add(userId);
    }
    setSelectedUsers(newSelected);
  };

  const deleteUsers = async (userIds: string[]) => {
    try {
      setDeletingUsers(true);
      
      const { data, error } = await supabase.functions.invoke('admin-delete-users', {
        body: { userIds }
      });

      if (error) throw error;

      if (data.deletedCount > 0) {
        toast({
          title: "Success",
          description: `Successfully deleted ${data.deletedCount} user(s)`,
        });
      }

      if (data.failedCount > 0) {
        toast({
          title: "Warning",
          description: `Failed to delete ${data.failedCount} user(s)`,
          variant: "destructive",
        });
      }

      setSelectedUsers(new Set());
      setUserToDelete(null);
      setShowDeleteDialog(false);
      fetchUsers();
    } catch (error) {
      console.error('Error deleting users:', error);
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to delete users"),
        variant: "destructive",
      });
    } finally {
      setDeletingUsers(false);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedUsers.size === 0) return;
    setShowDeleteDialog(true);
  };

  const confirmDeleteSelected = () => {
    deleteUsers(Array.from(selectedUsers));
  };

  const handleDeleteSingle = (userId: string) => {
    setUserToDelete(userId);
  };

  const confirmDeleteSingle = () => {
    if (userToDelete) {
      deleteUsers([userToDelete]);
    }
  };

  // Filter and sort users
  const filteredUsers = React.useMemo(() => {
    let result = [...users];

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(user => 
        user.email.toLowerCase().includes(query)
      );
    }

    // Apply plan filter
    if (planFilter !== "all") {
      result = result.filter(user => {
        const displayPlan = getDisplayPlanType(user);
        return displayPlan === planFilter;
      });
    }

    // Apply sorting
    result.sort((a, b) => {
      switch (sortBy) {
        case "newest":
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case "oldest":
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        case "email-asc":
          return a.email.localeCompare(b.email);
        case "email-desc":
          return b.email.localeCompare(a.email);
        case "plan": {
          const planOrder = { plus: 0, pro: 1, trial: 2, free: 3 };
          const aPlan = getDisplayPlanType(a);
          const bPlan = getDisplayPlanType(b);
          return (planOrder[aPlan as keyof typeof planOrder] || 4) - 
                 (planOrder[bPlan as keyof typeof planOrder] || 4);
        }
        default:
          return 0;
      }
    });

    return result;
  }, [users, searchQuery, planFilter, sortBy]);

  // Paginated users
  const paginatedUsers = React.useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredUsers.slice(startIndex, startIndex + pageSize);
  }, [filteredUsers, currentPage, pageSize]);

  const totalPages = Math.ceil(filteredUsers.length / pageSize);

  // Reset to page 1 when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, planFilter, sortBy, pageSize]);

  const toggleAllUsers = () => {
    const allPaginatedSelected = paginatedUsers.length > 0 && paginatedUsers.every(u => selectedUsers.has(u.user_id));
    
    if (allPaginatedSelected) {
      // Deselect all users on current page
      const newSelected = new Set(selectedUsers);
      paginatedUsers.forEach(u => newSelected.delete(u.user_id));
      setSelectedUsers(newSelected);
    } else {
      // Select all users on current page
      const newSelected = new Set(selectedUsers);
      paginatedUsers.forEach(u => newSelected.add(u.user_id));
      setSelectedUsers(newSelected);
    }
  };

  const clearFilters = () => {
    setSearchQuery("");
    setPlanFilter("all");
    setSortBy("newest");
  };

  const hasActiveFilters = searchQuery.trim() !== "" || planFilter !== "all" || sortBy !== "newest";

  // Mobile user card component
  const MobileUserCard = ({ user }: { user: UserSubscription }) => (
    <Card className="mb-3">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Checkbox
              checked={selectedUsers.has(user.user_id)}
              onCheckedChange={() => toggleUserSelection(user.user_id)}
              aria-label={`Select ${user.email}`}
            />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm truncate">{user.email}</p>
              <p className="text-xs text-muted-foreground">
                Joined {new Date(user.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => openAssignmentModal(user)}>
                <Link2 className="h-4 w-4 mr-2" />
                Assign Widgets
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setEditingEmail({ userId: user.user_id, email: user.email })}>
                <Mail className="h-4 w-4 mr-2" />
                Update Email
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setEditingPassword(user.user_id)}>
                <KeyRound className="h-4 w-4 mr-2" />
                Update Password
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={() => deleteUsers([user.user_id])}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete User
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(() => {
            const displayPlan = getDisplayPlanType(user);
            const daysRemaining = displayPlan === 'trial' ? getTrialDaysRemaining(user) : null;
            return (
              <div className="flex items-center gap-1.5">
                <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                  displayPlan === 'plus' ? 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200' :
                  displayPlan === 'pro' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' :
                  displayPlan === 'trial' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' :
                  'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200'
                }`}>
                  {displayPlan.toUpperCase()}
                </span>
                {daysRemaining !== null && (
                  <span className={`text-xs font-medium ${
                    daysRemaining <= 3 ? 'text-red-600 dark:text-red-400' :
                    daysRemaining <= 7 ? 'text-amber-600 dark:text-amber-400' :
                    'text-muted-foreground'
                  }`}>
                    {daysRemaining}d left
                  </span>
                )}
              </div>
            );
          })()}
          <span className="text-xs text-muted-foreground">
            {user.widget_limit === 9999 ? 'Unlimited' : user.widget_limit} widgets
          </span>
        </div>

        {/* Subscription info for paid users */}
        {(() => {
          const isPaidPlan = user.plan_type === 'pro' || user.plan_type === 'plus';
          if (!isPaidPlan || !user.stripe_subscription_id) return null;
          
          const startDate = user.updated_at ? new Date(user.updated_at) : null;
          const renewalDate = user.current_period_end ? new Date(user.current_period_end) : null;
          const now = new Date();
          const daysUntilRenewal = renewalDate 
            ? Math.ceil((renewalDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
            : null;
          
          return (
            <div className="mt-2 text-xs border-l-2 border-primary/30 pl-2">
              {startDate && (
                <p className="text-muted-foreground">
                  Started: {startDate.toLocaleDateString()}
                </p>
              )}
              {renewalDate ? (
                <p className={daysUntilRenewal !== null && daysUntilRenewal <= 7 
                  ? 'text-amber-600 dark:text-amber-400 font-medium' 
                  : 'text-muted-foreground'
                }>
                  Renews: {renewalDate.toLocaleDateString()}
                  {daysUntilRenewal !== null && daysUntilRenewal <= 7 && (
                    <span className="ml-1">({daysUntilRenewal}d)</span>
                  )}
                </p>
              ) : (
                <p className="text-muted-foreground italic">Renewal date pending</p>
              )}
            </div>
          );
        })()}

        <div className="mt-3 flex gap-2">
          <Select
            value={user.plan_type}
            onValueChange={(value) => updateUserPlan(user.user_id, value)}
          >
            <SelectTrigger className="flex-1 h-8 text-xs">
              <SelectValue placeholder="Change plan" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="free">Free</SelectItem>
              <SelectItem value="pro">Pro</SelectItem>
              <SelectItem value="plus">Plus</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => toggleUserExpansion(user.user_id)}
          >
            {expandedUsers.has(user.user_id) ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </Button>
        </div>

        {expandedUsers.has(user.user_id) && (
          <div className="mt-4 pt-4 border-t space-y-4">
            {/* Owned Widgets */}
            <div>
              <h4 className="font-semibold text-sm mb-2">Owned Widgets ({userWidgets[user.user_id]?.length || 0})</h4>
              {userWidgets[user.user_id]?.length > 0 ? (
                <div className="space-y-2">
                  {userWidgets[user.user_id].map((widget) => (
                    <div key={widget.id} className="flex items-center justify-between p-2 bg-muted rounded text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{widget.widget_title || 'Untitled'}</p>
                        <p className="text-xs text-muted-foreground truncate">{widget.domain}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-xs shrink-0 ml-2 ${
                        widget.enabled 
                          ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' 
                          : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                      }`}>
                        {widget.enabled ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">No widgets owned</p>
              )}
            </div>

            {/* Assigned Widgets */}
            <div>
              <h4 className="font-semibold text-sm mb-2 flex items-center gap-2">
                <Link2 className="h-3 w-3" />
                Assigned ({userAssignedWidgets[user.user_id]?.length || 0})
              </h4>
              {userAssignedWidgets[user.user_id]?.length > 0 ? (
                <div className="space-y-2">
                  {userAssignedWidgets[user.user_id].map((assignment) => (
                    <div key={assignment.id} className="flex items-center justify-between p-2 bg-primary/5 rounded border border-primary/20 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{assignment.widget?.widget_title || 'Untitled'}</p>
                        <p className="text-xs text-muted-foreground truncate">{assignment.widget?.domain}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">No widgets assigned</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <>
      <SEOHead
        title="User Management - ZeroHassle AI Admin"
        description="Manage users, subscriptions, and widget assignments."
        noIndex={true}
      />
      <div className="min-h-screen bg-background p-3 md:p-6">
      <div className="container mx-auto max-w-6xl">
        <Card>
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => navigate('/widget')}
                  className="shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </Button>
                <Shield className="w-5 h-5 md:w-6 md:h-6 text-primary shrink-0" />
                <CardTitle className="text-xl md:text-3xl truncate">User Management</CardTitle>
              </div>
              
              {/* Desktop buttons */}
              <div className="hidden lg:flex gap-2">
                <Button variant="outline" size="sm" onClick={() => navigate('/admin/settings')}>
                  <Settings className="h-4 w-4 mr-2" />
                  Settings
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate('/admin/health')}>
                  <Activity className="h-4 w-4 mr-2" />
                  Health
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate('/admin/audit-log')}>
                  <Activity className="h-4 w-4 mr-2" />
                  Audit Trail
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate('/admin/chat-logs')}>
                  <MessageSquare className="h-4 w-4 mr-2" />
                  Chat Logs
                </Button>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button size="sm">
                      <UserPlus className="h-4 w-4 mr-2" />
                      Create User
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Create New User</DialogTitle>
                      <DialogDescription>
                        Create a new user account with email and password
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                      <div className="grid gap-2">
                        <Label htmlFor="email">Email</Label>
                        <Input
                          id="email"
                          type="email"
                          value={newUserEmail}
                          onChange={(e) => setNewUserEmail(e.target.value)}
                          placeholder="user@example.com"
                        />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="password">Password</Label>
                        <Input
                          id="password"
                          type="password"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          placeholder="Enter password"
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button onClick={createNewUser}>Create User</Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <Button variant="outline" size="sm" onClick={handleLogout}>
                  <LogOut className="h-4 w-4 mr-2" />
                  Logout
                </Button>
              </div>

              {/* Mobile menu */}
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="icon" className="lg:hidden shrink-0">
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[280px]">
                  <SheetHeader>
                    <SheetTitle>Menu</SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-col gap-2 mt-6">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button className="justify-start" onClick={() => setMobileMenuOpen(false)}>
                          <UserPlus className="h-4 w-4 mr-2" />
                          Create User
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Create New User</DialogTitle>
                          <DialogDescription>
                            Create a new user account with email and password
                          </DialogDescription>
                        </DialogHeader>
                        <div className="grid gap-4 py-4">
                          <div className="grid gap-2">
                            <Label htmlFor="mobile-email">Email</Label>
                            <Input
                              id="mobile-email"
                              type="email"
                              value={newUserEmail}
                              onChange={(e) => setNewUserEmail(e.target.value)}
                              placeholder="user@example.com"
                            />
                          </div>
                          <div className="grid gap-2">
                            <Label htmlFor="mobile-password">Password</Label>
                            <Input
                              id="mobile-password"
                              type="password"
                              value={newUserPassword}
                              onChange={(e) => setNewUserPassword(e.target.value)}
                              placeholder="Enter password"
                            />
                          </div>
                        </div>
                        <DialogFooter>
                          <Button onClick={createNewUser}>Create User</Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                    <Button variant="outline" className="justify-start" onClick={() => { navigate('/admin/settings'); setMobileMenuOpen(false); }}>
                      <Settings className="h-4 w-4 mr-2" />
                      Settings
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => { navigate('/admin/health'); setMobileMenuOpen(false); }}>
                      <Activity className="h-4 w-4 mr-2" />
                      Health Check
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => { navigate('/admin/audit-log'); setMobileMenuOpen(false); }}>
                      <Activity className="h-4 w-4 mr-2" />
                      Audit Trail
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => { navigate('/admin/chat-logs'); setMobileMenuOpen(false); }}>
                      <MessageSquare className="h-4 w-4 mr-2" />
                      View Chat Logs
                    </Button>
                    <div className="border-t my-2" />
                    <Button variant="outline" className="justify-start text-destructive" onClick={() => { handleLogout(); setMobileMenuOpen(false); }}>
                      <LogOut className="h-4 w-4 mr-2" />
                      Logout
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
            <CardDescription className="text-sm">
              Manage user subscriptions and plan assignments
            </CardDescription>
          </CardHeader>
          <CardContent className="px-3 md:px-6">
            {/* Search and Filter Controls */}
            <div className="mb-4 md:mb-6 space-y-3">
              {/* Search Input */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 pr-10"
                />
                {searchQuery && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="absolute right-1 top-1/2 transform -translate-y-1/2 h-7 w-7 p-0"
                    onClick={() => setSearchQuery("")}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              {/* Filters Row */}
              <div className="flex flex-wrap gap-2">
                {/* Plan Filter */}
                <Select value={planFilter} onValueChange={setPlanFilter}>
                  <SelectTrigger className="w-[130px] h-9 text-sm">
                    <Filter className="h-3 w-3 mr-1" />
                    <SelectValue placeholder="Plan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Plans</SelectItem>
                    <SelectItem value="trial">Trial</SelectItem>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="plus">Plus</SelectItem>
                  </SelectContent>
                </Select>

                {/* Sort Options */}
                <Select value={sortBy} onValueChange={setSortBy}>
                  <SelectTrigger className="w-[140px] h-9 text-sm">
                    <SelectValue placeholder="Sort" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="newest">Newest</SelectItem>
                    <SelectItem value="oldest">Oldest</SelectItem>
                    <SelectItem value="email-asc">Email A-Z</SelectItem>
                    <SelectItem value="email-desc">Email Z-A</SelectItem>
                    <SelectItem value="plan">By Plan</SelectItem>
                  </SelectContent>
                </Select>

                {/* Clear Filters Button */}
                {hasActiveFilters && (
                  <Button variant="outline" size="sm" onClick={clearFilters} className="h-9">
                    <X className="h-3 w-3 mr-1" />
                    Clear
                  </Button>
                )}

                {/* Page Size Selector */}
                <Select value={pageSize.toString()} onValueChange={(v) => setPageSize(Number(v))}>
                  <SelectTrigger className="w-[110px] h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="20">20 / page</SelectItem>
                    <SelectItem value="50">50 / page</SelectItem>
                    <SelectItem value="100">100 / page</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Results Count */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs md:text-sm text-muted-foreground">
                <span>
                  Showing {paginatedUsers.length} of {filteredUsers.length} user(s)
                  {hasActiveFilters && " (filtered)"}
                </span>
                {totalPages > 1 && (
                  <span>
                    Page {currentPage} of {totalPages}
                  </span>
                )}
              </div>
            </div>

            {loading ? (
              <div className="text-center py-8">Loading users...</div>
            ) : filteredUsers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Users className="w-12 h-12 mx-auto mb-4 opacity-50" />
                {users.length === 0 ? (
                  <p>No users found</p>
                ) : (
                  <div>
                    <p>No users match your filters</p>
                    <Button variant="link" onClick={clearFilters} className="mt-2">
                      Clear filters
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {selectedUsers.size > 0 && (
                  <div className="flex items-center justify-between mb-4 p-3 bg-muted rounded-lg">
                    <span className="text-sm font-medium">
                      {selectedUsers.size} selected
                    </span>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" size="sm" disabled={deletingUsers}>
                          {deletingUsers ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1" />}
                          Delete
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete {selectedUsers.size} user(s)?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This action cannot be undone. All associated data will be deleted.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={confirmDeleteSelected} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Delete Users
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                )}

                {/* Mobile Card View */}
                {isMobile ? (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 mb-3 p-2 bg-muted/50 rounded">
                      <Checkbox
                        checked={paginatedUsers.length > 0 && paginatedUsers.every(u => selectedUsers.has(u.user_id))}
                        onCheckedChange={toggleAllUsers}
                        aria-label="Select all users on this page"
                      />
                      <span className="text-sm text-muted-foreground">Select all on page</span>
                    </div>
                    {paginatedUsers.map((user) => (
                      <MobileUserCard key={user.user_id} user={user} />
                    ))}
                  </div>
                ) : (
                  /* Desktop Table View */
                  <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            checked={paginatedUsers.length > 0 && paginatedUsers.every(u => selectedUsers.has(u.user_id))}
                            onCheckedChange={toggleAllUsers}
                            aria-label="Select all users on this page"
                          />
                        </TableHead>
                        <TableHead className="w-8"></TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Current Plan</TableHead>
                        <TableHead>Subscription</TableHead>
                        <TableHead>Widget Limit</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead>Change Plan</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedUsers.map((user) => (
                        <React.Fragment key={user.user_id}>
                          <TableRow>
                            <TableCell>
                              <Checkbox
                                checked={selectedUsers.has(user.user_id)}
                                onCheckedChange={() => toggleUserSelection(user.user_id)}
                                aria-label={`Select ${user.email}`}
                              />
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => toggleUserExpansion(user.user_id)}
                              >
                                {expandedUsers.has(user.user_id) ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </Button>
                            </TableCell>
                          <TableCell className="font-medium">{user.email}</TableCell>
                          <TableCell>
                            {(() => {
                              const displayPlan = getDisplayPlanType(user);
                              const daysRemaining = displayPlan === 'trial' ? getTrialDaysRemaining(user) : null;
                              return (
                                <div className="flex items-center gap-1.5">
                                  <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                                    displayPlan === 'plus' ? 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200' :
                                    displayPlan === 'pro' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' :
                                    displayPlan === 'trial' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' :
                                    'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200'
                                  }`}>
                                    {displayPlan.toUpperCase()}
                                  </span>
                                  {daysRemaining !== null && (
                                    <span className={`text-xs font-medium ${
                                      daysRemaining <= 3 ? 'text-red-600 dark:text-red-400' :
                                      daysRemaining <= 7 ? 'text-amber-600 dark:text-amber-400' :
                                      'text-muted-foreground'
                                    }`}>
                                      {daysRemaining}d left
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </TableCell>
                          <TableCell>
                            {(() => {
                              const isPaidPlan = user.plan_type === 'pro' || user.plan_type === 'plus';
                              if (!isPaidPlan || !user.stripe_subscription_id) {
                                return <span className="text-muted-foreground text-xs">—</span>;
                              }
                              
                              const startDate = user.updated_at ? new Date(user.updated_at) : null;
                              const renewalDate = user.current_period_end ? new Date(user.current_period_end) : null;
                              const now = new Date();
                              const daysUntilRenewal = renewalDate 
                                ? Math.ceil((renewalDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
                                : null;
                              
                              return (
                                <div className="flex flex-col gap-0.5 text-xs">
                                  {startDate && (
                                    <span className="text-muted-foreground">
                                      Started: {startDate.toLocaleDateString()}
                                    </span>
                                  )}
                                  {renewalDate && (
                                    <span className={daysUntilRenewal !== null && daysUntilRenewal <= 7 
                                      ? 'text-amber-600 dark:text-amber-400 font-medium' 
                                      : 'text-muted-foreground'
                                    }>
                                      Renews: {renewalDate.toLocaleDateString()}
                                      {daysUntilRenewal !== null && daysUntilRenewal <= 7 && (
                                        <span className="ml-1">({daysUntilRenewal}d)</span>
                                      )}
                                    </span>
                                  )}
                                  {!renewalDate && (
                                    <span className="text-muted-foreground italic">
                                      Renewal date pending
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </TableCell>
                          <TableCell>
                            {editingWidgetLimit === user.user_id ? (
                              <div className="flex items-center gap-2">
                                <Input
                                  type="number"
                                  min="0"
                                  value={tempWidgetLimit}
                                  onChange={(e) => setTempWidgetLimit(e.target.value)}
                                  className="w-24"
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      saveWidgetLimit(user.user_id);
                                    } else if (e.key === 'Escape') {
                                      setEditingWidgetLimit(null);
                                    }
                                  }}
                                />
                                <Button
                                  size="sm"
                                  onClick={() => saveWidgetLimit(user.user_id)}
                                >
                                  <Save className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingWidgetLimit(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <button
                                onClick={() => startEditingWidgetLimit(user.user_id, user.widget_limit)}
                                className="hover:underline cursor-pointer"
                              >
                                {user.widget_limit === 9999 ? 'Unlimited' : user.widget_limit}
                              </button>
                            )}
                          </TableCell>
                          <TableCell>{new Date(user.created_at).toLocaleDateString()}</TableCell>
                          <TableCell>
                            <Select
                              value={user.plan_type}
                              onValueChange={(value) => updateUserPlan(user.user_id, value)}
                            >
                              <SelectTrigger className="w-32">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="free">Free</SelectItem>
                                <SelectItem value="pro">Pro</SelectItem>
                                <SelectItem value="plus">Plus</SelectItem>
                              </SelectContent>
                            </Select>
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openAssignmentModal(user)}
                                title="Assign to Widgets"
                              >
                                <Link2 className="h-4 w-4" />
                              </Button>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setEditingEmail({ userId: user.user_id, email: user.email })}
                                  >
                                    <Mail className="h-4 w-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Update Email</DialogTitle>
                                    <DialogDescription>
                                      Update the email address for this user
                                    </DialogDescription>
                                  </DialogHeader>
                                  <div className="grid gap-4 py-4">
                                    <div className="grid gap-2">
                                      <Label htmlFor="new-email">New Email</Label>
                                      <Input
                                        id="new-email"
                                        type="email"
                                        value={editingEmail?.email || ""}
                                        onChange={(e) => setEditingEmail(editingEmail ? { ...editingEmail, email: e.target.value } : null)}
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <Button onClick={updateUserEmail}>Update Email</Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setEditingPassword(user.user_id)}
                                  >
                                    <KeyRound className="h-4 w-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>Update Password</DialogTitle>
                                    <DialogDescription>
                                      Set a new password for this user
                                    </DialogDescription>
                                  </DialogHeader>
                                  <div className="grid gap-4 py-4">
                                    <div className="grid gap-2">
                                      <Label htmlFor="new-password">New Password</Label>
                                      <Input
                                        id="new-password"
                                        type="password"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        placeholder="Enter new password"
                                      />
                                    </div>
                                  </div>
                                  <DialogFooter>
                                    <Button onClick={() => editingPassword && updateUserPassword(editingPassword)}>
                                      Update Password
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Delete user?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      This action cannot be undone. This will permanently delete the user
                                      "{user.email}" and all their associated data including widgets, conversations, and subscriptions.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction
                                      onClick={() => deleteUsers([user.user_id])}
                                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                    >
                                      {deletingUsers ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                      ) : null}
                                      Delete User
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </div>
                          </TableCell>
                        </TableRow>
                        {expandedUsers.has(user.user_id) && (
                          <TableRow>
                            <TableCell colSpan={8} className="bg-muted/50">
                              <div className="p-4 space-y-6">
                                {/* Owned Widgets */}
                                <div>
                                  <h4 className="font-semibold mb-2">Owned Widgets ({userWidgets[user.user_id]?.length || 0})</h4>
                                  {userWidgets[user.user_id]?.length > 0 ? (
                                    <div className="space-y-2">
                                      {userWidgets[user.user_id].map((widget) => (
                                        <div key={widget.id} className="flex items-center justify-between p-2 bg-background rounded border">
                                          <div>
                                            <p className="font-medium">{widget.widget_title || 'Untitled Widget'}</p>
                                            <p className="text-sm text-muted-foreground">{widget.domain}</p>
                                          </div>
                                          <span className={`px-2 py-1 rounded text-xs ${
                                            widget.enabled 
                                              ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' 
                                              : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
                                          }`}>
                                            {widget.enabled ? 'Active' : 'Inactive'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-muted-foreground text-sm">No widgets owned</p>
                                  )}
                                </div>

                                {/* Assigned Widgets */}
                                <div>
                                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                                    <Link2 className="h-4 w-4" />
                                    Assigned Widgets ({userAssignedWidgets[user.user_id]?.length || 0})
                                  </h4>
                                  {userAssignedWidgets[user.user_id]?.length > 0 ? (
                                    <div className="space-y-2">
                                      {userAssignedWidgets[user.user_id].map((assignment) => (
                                        <div key={assignment.id} className="flex items-center justify-between p-2 bg-background rounded border border-primary/20">
                                          <div>
                                            <p className="font-medium">{assignment.widget?.widget_title || 'Untitled Widget'}</p>
                                            <p className="text-sm text-muted-foreground">{assignment.widget?.domain}</p>
                                          </div>
                                          <span className="px-2 py-1 rounded text-xs bg-primary/10 text-primary">
                                            Assigned {new Date(assignment.assigned_at).toLocaleDateString()}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-muted-foreground text-sm">No widgets assigned</p>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
                )}

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 mt-4 pt-4 border-t">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                    >
                      First
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                    >
                      Previous
                    </Button>
                    <span className="text-sm text-muted-foreground px-2">
                      {currentPage} / {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                    >
                      Next
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                    >
                      Last
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* Widget Assignment Modal */}
        <Dialog open={assignmentModalOpen} onOpenChange={setAssignmentModalOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Assign Widgets to User</DialogTitle>
              <DialogDescription>
                Manage widget assignments for {selectedUserForAssignment?.email}
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-6 py-4">
              {/* Assign New Widget */}
              <div className="space-y-3">
                <Label>Assign New Widget</Label>
                <div className="flex gap-2">
                  <Select
                    value={selectedWidgetToAssign}
                    onValueChange={setSelectedWidgetToAssign}
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="Select a widget to assign..." />
                    </SelectTrigger>
                    <SelectContent>
                      {getAvailableWidgetsForAssignment().length === 0 ? (
                        <SelectItem value="none" disabled>
                          No available widgets
                        </SelectItem>
                      ) : (
                        getAvailableWidgetsForAssignment().map((widget) => (
                          <SelectItem key={widget.id} value={widget.id}>
                            {widget.widget_title || 'Untitled'} ({widget.domain})
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                  <Button 
                    onClick={assignWidgetToUser}
                    disabled={!selectedWidgetToAssign || assigningWidget}
                  >
                    {assigningWidget ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    <span className="ml-2">Assign</span>
                  </Button>
                </div>
              </div>

              {/* Current Assignments */}
              <div className="space-y-3">
                <Label>Current Widget Assignments</Label>
                {loadingAssignments ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : userAssignments.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    No widgets assigned to this user yet
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {userAssignments.map((assignment) => {
                      const widget = allWidgets.find(w => w.id === assignment.widget_id);
                      return (
                        <div 
                          key={assignment.id} 
                          className="flex items-center justify-between p-3 bg-muted rounded-lg"
                        >
                          <div>
                            <p className="font-medium">
                              {widget?.widget_title || 'Untitled Widget'}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {widget?.domain || 'Unknown domain'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Assigned: {new Date(assignment.assigned_at).toLocaleDateString()}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => removeWidgetAssignment(assignment.id)}
                          >
                            <Unlink className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setAssignmentModalOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
    </>
  );
}
