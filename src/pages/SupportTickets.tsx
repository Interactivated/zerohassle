import { useState, useEffect, lazy, Suspense } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useWidgetAccess } from "@/hooks/useWidgetAccess";

// Lazy load the tickets list component
const SupportTicketsList = lazy(() => import("@/components/SupportTicketsList").then(m => ({ default: m.SupportTicketsList })));

export default function SupportTickets() {
  const navigate = useNavigate();
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { widgets, isLoading: widgetsLoading, isAdmin } = useWidgetAccess();

  useEffect(() => {
    // ProtectedRoute already ensures user is authenticated
    const getUserEmail = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.email) {
        setUserEmail(user.email);
      }
      setLoading(false);
    };
    getUserEmail();
  }, []);

  if (loading || widgetsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  // Get widget IDs the user has access to (unless admin who sees all)
  const accessibleWidgetIds = isAdmin ? undefined : widgets.map(w => w.id);

  return (
    <>
      <SEOHead
        title="My Support Tickets - ZeroHassle AI"
        description="Track and manage your support ticket requests."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
      <div className="container max-w-4xl mx-auto py-8 px-4">
        <div className="mb-6">
          <Button
            variant="ghost"
            onClick={() => navigate(-1)}
            className="mb-4"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back
          </Button>
          <h1 className="text-3xl font-bold">My Support Tickets</h1>
          <p className="text-muted-foreground mt-2">
            Track the status of your support requests
          </p>
        </div>

        <Suspense fallback={<div className="flex items-center justify-center p-8"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          <SupportTicketsList 
            visitorEmail={userEmail || undefined} 
            widgetIds={accessibleWidgetIds}
          />
        </Suspense>
      </div>
    </div>
    </>
  );
}
