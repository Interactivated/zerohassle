import { useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { SEOHead } from "@/components/SEOHead";

/**
 * Deep-link handler for push notifications.
 * Redirects to /support-dashboard with the session pre-selected.
 */
const OpenSession = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const conversationId = searchParams.get("conversation");
    
    // Build the redirect URL
    let redirectUrl = "/support-dashboard";
    const params = new URLSearchParams();
    
    if (id) {
      params.set("session", id);
    }
    if (conversationId) {
      params.set("conversation", conversationId);
    }
    
    if (params.toString()) {
      redirectUrl += `?${params.toString()}`;
    }
    
    // Use replace to avoid back-button issues
    navigate(redirectUrl, { replace: true });
  }, [id, searchParams, navigate]);

  return (
    <>
      <SEOHead
        title="Opening Session - ZeroHassle AI"
        description="Redirecting to support session."
        noIndex={true}
      />
      <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4" />
        <p className="text-muted-foreground">Opening session...</p>
      </div>
    </div>
    </>
  );
};

export default OpenSession;
