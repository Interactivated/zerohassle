import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SEOHead } from "@/components/SEOHead";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Home, LifeBuoy, LogOut, Settings as SettingsIcon, Shield, User } from "lucide-react";
import AgentSettings from "./AgentSettings";
import AdminSettings from "./AdminSettings";

const Settings = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [isAdmin, setIsAdmin] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        if (!cancelled) setChecked(true);
        return;
      }
      const { data } = await supabase.rpc("is_admin", { _user_id: user.id });
      if (!cancelled) {
        setIsAdmin(!!data);
        setChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const requested = params.get("tab") === "admin" ? "admin" : "profile";
  const tab = requested === "admin" && !isAdmin ? "profile" : requested;

  const handleTabChange = (next: string) => {
    const p = new URLSearchParams(params);
    if (next === "admin") p.set("tab", "admin"); else p.delete("tab");
    setParams(p, { replace: true });
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/");
  };

  return (
    <>
      <SEOHead
        title="Settings - ZeroHassle AI"
        description="Manage your profile and admin settings."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-30 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-b px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <SettingsIcon className="h-5 w-5 text-primary shrink-0" />
              <h1 className="text-lg md:text-xl font-bold whitespace-nowrap">Settings</h1>
            </div>
            <p className="text-xs md:text-sm text-muted-foreground hidden sm:block">
              Manage your profile and admin preferences
            </p>
          </div>

          <div className="flex items-center gap-1 md:gap-2 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => navigate("/support-dashboard")}
              title="Support"
              aria-label="Support"
            >
              <LifeBuoy className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => navigate("/widget")}
              title="Widget Dashboard"
              aria-label="Widget Dashboard"
            >
              <Home className="h-4 w-4" />
            </Button>
            <ThemeToggle />
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:flex"
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4 mr-2" />
              Log out
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="sm:hidden h-9 w-9"
              onClick={handleLogout}
              aria-label="Log out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main className="container mx-auto px-4 py-6">
          <Tabs value={tab} onValueChange={handleTabChange} className="w-full">
            <TabsList className={`grid w-full max-w-md mb-6 ${isAdmin ? "grid-cols-2" : "grid-cols-1"}`}>
              <TabsTrigger value="profile" className="gap-2">
                <User className="h-4 w-4" /> Profile
              </TabsTrigger>
              {isAdmin && (
                <TabsTrigger value="admin" className="gap-2">
                  <Shield className="h-4 w-4" /> Admin
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="profile" className="mt-0">
              <AgentSettings embedded />
            </TabsContent>

            {isAdmin && checked && (
              <TabsContent value="admin" className="mt-0">
                <AdminSettings embedded />
              </TabsContent>
            )}
          </Tabs>
        </main>
      </div>
    </>
  );
};

export default Settings;
