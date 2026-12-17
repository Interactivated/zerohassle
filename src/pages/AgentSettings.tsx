import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SEOHead } from "@/components/SEOHead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { NotificationPreferencesCard } from "@/components/NotificationPreferencesCard";
import { PushNotificationDebugPanel } from "@/components/PushNotificationDebugPanel";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { ArrowLeft, Bell, BellOff, Camera, Loader2, Save, User } from "lucide-react";

interface AgentProfile {
  id: string;
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  widget_id: string;
}

const AgentSettings = ({ embedded = false }: { embedded?: boolean } = {}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [profile, setProfile] = useState<AgentProfile | null>(null);
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    isSupported: pushSupported,
    isSubscribed: pushSubscribed,
    isLoading: pushLoading,
    permission: pushPermission,
    subscribe: subscribePush,
    unsubscribe: unsubscribePush,
  } = usePushNotifications();

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      // ProtectedRoute already ensures user is authenticated
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Get agent profile - take first one if multiple (agent can be on multiple widgets)
      const { data, error } = await supabase
        .from("support_agents")
        .select("*")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        toast({
          title: "Not a Support Agent",
          description: "You don't have a support agent profile",
          variant: "destructive",
        });
        navigate("/");
        return;
      }

      setProfile(data);
      setName(data.name);
      setAvatarUrl(data.avatar_url);
    } catch (error) {
      console.error("Error fetching profile:", error);
      toast({
        title: "Error",
        description: "Failed to load profile",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !profile) return;

    // Validate file type
    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid File",
        description: "Please select an image file",
        variant: "destructive",
      });
      return;
    }

    // Validate file size (max 2MB)
    if (file.size > 2 * 1024 * 1024) {
      toast({
        title: "File Too Large",
        description: "Please select an image under 2MB",
        variant: "destructive",
      });
      return;
    }

    setUploading(true);
    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${profile.user_id}/${Date.now()}.${fileExt}`;

      // Delete old avatar if exists
      if (avatarUrl) {
        const oldPath = avatarUrl.split("/agent-avatars/")[1];
        if (oldPath) {
          await supabase.storage.from("agent-avatars").remove([oldPath]);
        }
      }

      // Upload new avatar
      const { error: uploadError } = await supabase.storage
        .from("agent-avatars")
        .upload(fileName, file, { upsert: true });

      if (uploadError) throw uploadError;

      // Get public URL
      const { data: { publicUrl } } = supabase.storage
        .from("agent-avatars")
        .getPublicUrl(fileName);

      setAvatarUrl(publicUrl);

      // Update database
      const { error: updateError } = await supabase
        .from("support_agents")
        .update({ avatar_url: publicUrl })
        .eq("user_id", profile.user_id);

      if (updateError) throw updateError;

      toast({
        title: "Avatar Updated",
        description: "Your profile picture has been updated",
      });
    } catch (error) {
      console.error("Error uploading avatar:", error);
      toast({
        title: "Upload Failed",
        description: "Failed to upload avatar. Please try again.",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!profile || !name.trim()) return;

    setSaving(true);
    try {
      // Update all agent records for this user (in case they're on multiple widgets)
      const { error } = await supabase
        .from("support_agents")
        .update({ name: name.trim() })
        .eq("user_id", profile.user_id);

      if (error) throw error;

      toast({
        title: "Profile Updated",
        description: "Your changes have been saved",
      });
    } catch (error) {
      console.error("Error saving profile:", error);
      toast({
        title: "Save Failed",
        description: "Failed to save changes. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!pushSubscribed) {
      toast({
        title: "Enable push first",
        description: "Turn on push notifications to create a subscription, then send a test.",
        variant: "destructive",
      });
      return;
    }

    setSendingTestPush(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-test-push", {
        body: {
          title: "Test notification",
          body: "If you see this, push notifications are working on this device.",
          data: { url: "/support-dashboard", source: "test" },
        },
      });

      if (error) throw error;

      toast({
        title: "Test push sent",
        description: `Sent: ${data?.sent ?? 0}, Failed: ${data?.failed ?? 0}`,
      });
    } catch (error) {
      console.error("Error sending test push:", error);
      toast({
        title: "Test push failed",
        description: "Could not send a test notification. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSendingTestPush(false);
    }
  };

  if (loading) {
    return (
      <div className={`${embedded ? "py-12" : "min-h-screen bg-background"} flex items-center justify-center`}>
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const body = (
    <div className={embedded ? "" : "container max-w-2xl py-8 px-4"}>

        <Card>
          <CardHeader>
            <CardTitle>Your Profile</CardTitle>
            <CardDescription>
              Customize how you appear to customers in chat conversations
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Avatar Section */}
            <div className="flex flex-col items-center gap-4">
              <div className="relative group">
                <Avatar className="h-24 w-24 border-4 border-muted">
                  <AvatarImage src={avatarUrl || undefined} alt={name} />
                  <AvatarFallback className="text-2xl bg-primary text-primary-foreground">
                    {name?.charAt(0)?.toUpperCase() || <User className="h-10 w-10" />}
                  </AvatarFallback>
                </Avatar>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="h-6 w-6 text-white animate-spin" />
                  ) : (
                    <Camera className="h-6 w-6 text-white" />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </div>
              <p className="text-sm text-muted-foreground">
                Click to upload a profile picture (max 2MB)
              </p>
            </div>

            {/* Name Field */}
            <div className="space-y-2">
              <Label htmlFor="name">Display Name</Label>
              <Input
                id="name"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
              />
              <p className="text-xs text-muted-foreground">
                This is how your name appears to customers in chat
              </p>
            </div>

            {/* Email (read-only) */}
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                value={profile?.email || ""}
                disabled
                className="bg-muted"
              />
              <p className="text-xs text-muted-foreground">
                Email cannot be changed
              </p>
            </div>

            {/* Push Notifications Section - Only show if browser supports it */}
            {pushSupported ? (
              <div className="space-y-3 pt-4 border-t">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="flex items-center gap-2">
                      {pushSubscribed ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                      Push Notifications
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Get notified when visitors request live support
                    </p>
                  </div>
                  <Switch
                    checked={pushSubscribed}
                    disabled={pushLoading}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        if (Notification.permission === "denied") {
                          toast({
                            title: "Notifications blocked",
                            description:
                              "Enable notifications for this site in your browser settings, then try again.",
                            variant: "destructive",
                          });
                          return;
                        }
                        subscribePush();
                        return;
                      }

                      unsubscribePush();
                    }}
                  />
                </div>
                {pushPermission === "denied" && (
                  <p className="text-xs text-destructive">
                    Notifications are blocked. Please enable them in your browser settings.
                  </p>
                )}

                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">Send a test notification to this device.</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleSendTestPush}
                    disabled={!pushSubscribed || pushLoading || sendingTestPush}
                  >
                    {sendingTestPush ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      "Send Test"
                    )}
                  </Button>
                </div>

                {/* Debug Panel */}
                <PushNotificationDebugPanel />
              </div>
            ) : (
              <div className="space-y-2 pt-4 border-t">
                <div className="space-y-0.5">
                  <Label className="flex items-center gap-2">
                    <BellOff className="h-4 w-4" />
                    Push Notifications
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Push notifications are not supported on this browser. 
                    {/iPad|iPhone|iPod/.test(navigator.userAgent) && (
                      <span className="block mt-1">
                        On iOS, push notifications are only available in Safari or when the app is installed to your home screen.
                      </span>
                    )}
                  </p>
                </div>
              </div>
            )}

            {/* Install App Section - Always show */}
            <PWAInstallPrompt />

            {/* Save Button */}
            <Button 
              onClick={handleSave} 
              disabled={saving || !name.trim() || name === profile?.name}
              className="w-full"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Save Changes
                </>
              )}
            </Button>
          </CardContent>
        </Card>

      {/* Notification Preferences Card */}
      <NotificationPreferencesCard />
    </div>
  );

  if (embedded) return body;

  return (
    <>
      <SEOHead
        title="Agent Profile Settings - ZeroHassle AI"
        description="Update your support agent profile, avatar, and notification preferences."
        noIndex={true}
      />
      <div className="min-h-screen bg-background">
        <div className="border-b px-4 py-3 flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate("/support-dashboard")}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold">Profile Settings</h1>
            <p className="text-sm text-muted-foreground">Update your agent profile</p>
          </div>
        </div>
        {body}
      </div>
    </>
  );
};


export default AgentSettings;
