import { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader2, Save, Bell, Clock, Package, Mail, MessageSquare, Phone, Send, ChevronDown } from "lucide-react";
import { useNotificationPreferences } from "@/hooks/useNotificationPreferences";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Amsterdam",
  "Europe/Berlin",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Australia/Sydney",
];

export const NotificationPreferencesCard = () => {
  const { preferences, isLoading, isSaving, savePreferences } = useNotificationPreferences();
  
  // Collapsible section states - all closed by default
  const [emailOpen, setEmailOpen] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [quietHoursOpen, setQuietHoursOpen] = useState(false);
  
  const [localPrefs, setLocalPrefs] = useState({
    notify_first_message_only: false,
    bundle_notifications: false,
    bundle_interval_minutes: 5,
    quiet_hours_enabled: false,
    quiet_hours_start: "22:00",
    quiet_hours_end: "08:00",
    quiet_hours_timezone: "UTC",
    email_enabled: true,
    email_daily_recap: true,
    email_human_support_requests: true,
    daily_recap_hour: 18,
    daily_recap_timezone: "Europe/Amsterdam",
    // SMS
    sms_enabled: false,
    sms_phone_number: "",
    sms_new_requests: true,
    sms_new_messages: false,
    sms_ticket_updates: true,
    // WhatsApp
    whatsapp_enabled: false,
    whatsapp_phone_number: "",
    whatsapp_new_requests: true,
    whatsapp_new_messages: false,
    whatsapp_ticket_updates: true,
  });

  const [hasChanges, setHasChanges] = useState(false);
  const [testingSms, setTestingSms] = useState(false);
  const [testingWhatsApp, setTestingWhatsApp] = useState(false);

  useEffect(() => {
    if (preferences) {
      setLocalPrefs({
        notify_first_message_only: preferences.notify_first_message_only,
        bundle_notifications: preferences.bundle_notifications,
        bundle_interval_minutes: preferences.bundle_interval_minutes,
        quiet_hours_enabled: preferences.quiet_hours_enabled,
        quiet_hours_start: preferences.quiet_hours_start,
        quiet_hours_end: preferences.quiet_hours_end,
        quiet_hours_timezone: preferences.quiet_hours_timezone,
        email_enabled: preferences.email_enabled ?? true,
        email_daily_recap: preferences.email_daily_recap ?? true,
        email_human_support_requests: preferences.email_human_support_requests ?? true,
        daily_recap_hour: preferences.daily_recap_hour ?? 18,
        daily_recap_timezone: preferences.daily_recap_timezone ?? "Europe/Amsterdam",
        // SMS
        sms_enabled: preferences.sms_enabled ?? false,
        sms_phone_number: preferences.sms_phone_number ?? "",
        sms_new_requests: preferences.sms_new_requests ?? true,
        sms_new_messages: preferences.sms_new_messages ?? false,
        sms_ticket_updates: preferences.sms_ticket_updates ?? true,
        // WhatsApp
        whatsapp_enabled: preferences.whatsapp_enabled ?? false,
        whatsapp_phone_number: preferences.whatsapp_phone_number ?? "",
        whatsapp_new_requests: preferences.whatsapp_new_requests ?? true,
        whatsapp_new_messages: preferences.whatsapp_new_messages ?? false,
        whatsapp_ticket_updates: preferences.whatsapp_ticket_updates ?? true,
      });
    }
  }, [preferences]);

  // Track initial preferences to compare against for detecting changes
  const [initialPrefs, setInitialPrefs] = useState<typeof localPrefs | null>(null);

  useEffect(() => {
    if (preferences && !initialPrefs) {
      // Store initial preferences when first loaded
      setInitialPrefs({
        notify_first_message_only: preferences.notify_first_message_only,
        bundle_notifications: preferences.bundle_notifications,
        bundle_interval_minutes: preferences.bundle_interval_minutes,
        quiet_hours_enabled: preferences.quiet_hours_enabled,
        quiet_hours_start: preferences.quiet_hours_start,
        quiet_hours_end: preferences.quiet_hours_end,
        quiet_hours_timezone: preferences.quiet_hours_timezone,
        email_enabled: preferences.email_enabled ?? true,
        email_daily_recap: preferences.email_daily_recap ?? true,
        email_human_support_requests: preferences.email_human_support_requests ?? true,
        daily_recap_hour: preferences.daily_recap_hour ?? 18,
        daily_recap_timezone: preferences.daily_recap_timezone ?? "Europe/Amsterdam",
        sms_enabled: preferences.sms_enabled ?? false,
        sms_phone_number: preferences.sms_phone_number ?? "",
        sms_new_requests: preferences.sms_new_requests ?? true,
        sms_new_messages: preferences.sms_new_messages ?? false,
        sms_ticket_updates: preferences.sms_ticket_updates ?? true,
        whatsapp_enabled: preferences.whatsapp_enabled ?? false,
        whatsapp_phone_number: preferences.whatsapp_phone_number ?? "",
        whatsapp_new_requests: preferences.whatsapp_new_requests ?? true,
        whatsapp_new_messages: preferences.whatsapp_new_messages ?? false,
        whatsapp_ticket_updates: preferences.whatsapp_ticket_updates ?? true,
      });
    }
  }, [preferences, initialPrefs]);

  useEffect(() => {
    if (!initialPrefs) {
      setHasChanges(false);
      return;
    }
    
    const changed = 
      localPrefs.notify_first_message_only !== initialPrefs.notify_first_message_only ||
      localPrefs.bundle_notifications !== initialPrefs.bundle_notifications ||
      localPrefs.bundle_interval_minutes !== initialPrefs.bundle_interval_minutes ||
      localPrefs.quiet_hours_enabled !== initialPrefs.quiet_hours_enabled ||
      localPrefs.quiet_hours_start !== initialPrefs.quiet_hours_start ||
      localPrefs.quiet_hours_end !== initialPrefs.quiet_hours_end ||
      localPrefs.quiet_hours_timezone !== initialPrefs.quiet_hours_timezone ||
      localPrefs.email_enabled !== initialPrefs.email_enabled ||
      localPrefs.email_daily_recap !== initialPrefs.email_daily_recap ||
      localPrefs.email_human_support_requests !== initialPrefs.email_human_support_requests ||
      localPrefs.daily_recap_hour !== initialPrefs.daily_recap_hour ||
      localPrefs.daily_recap_timezone !== initialPrefs.daily_recap_timezone ||
      // SMS
      localPrefs.sms_enabled !== initialPrefs.sms_enabled ||
      localPrefs.sms_phone_number !== initialPrefs.sms_phone_number ||
      localPrefs.sms_new_requests !== initialPrefs.sms_new_requests ||
      localPrefs.sms_new_messages !== initialPrefs.sms_new_messages ||
      localPrefs.sms_ticket_updates !== initialPrefs.sms_ticket_updates ||
      // WhatsApp
      localPrefs.whatsapp_enabled !== initialPrefs.whatsapp_enabled ||
      localPrefs.whatsapp_phone_number !== initialPrefs.whatsapp_phone_number ||
      localPrefs.whatsapp_new_requests !== initialPrefs.whatsapp_new_requests ||
      localPrefs.whatsapp_new_messages !== initialPrefs.whatsapp_new_messages ||
      localPrefs.whatsapp_ticket_updates !== initialPrefs.whatsapp_ticket_updates;
    
    setHasChanges(changed);
  }, [localPrefs, initialPrefs]);

  const handleSave = async () => {
    const success = await savePreferences(localPrefs);
    if (success) {
      // Update initialPrefs to current values after successful save
      setInitialPrefs({ ...localPrefs });
    }
  };

  const handleTestSms = async () => {
    if (!localPrefs.sms_phone_number) {
      toast.error("Please enter a phone number first");
      return;
    }
    
    // Validate phone number format
    const phoneRegex = /^\+[1-9]\d{1,14}$/;
    if (!phoneRegex.test(localPrefs.sms_phone_number)) {
      toast.error("Invalid phone number format. Use E.164 format (e.g., +1234567890)");
      return;
    }

    setTestingSms(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-twilio-notification', {
        body: {
          type: 'sms',
          to: localPrefs.sms_phone_number,
          message: '🧪 Test SMS from ZeroHassle! If you received this, your SMS notifications are working correctly.',
          notificationType: 'test',
        }
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success("Test SMS sent successfully!");
    } catch (error) {
      console.error('[Test SMS] Error:', error);
      toast.error(getErrorMessage(error, "Failed to send test SMS"));
    } finally {
      setTestingSms(false);
    }
  };

  const handleTestWhatsApp = async () => {
    if (!localPrefs.whatsapp_phone_number) {
      toast.error("Please enter a WhatsApp number first");
      return;
    }
    
    // Validate phone number format
    const phoneRegex = /^\+[1-9]\d{1,14}$/;
    if (!phoneRegex.test(localPrefs.whatsapp_phone_number)) {
      toast.error("Invalid phone number format. Use E.164 format (e.g., +1234567890)");
      return;
    }

    setTestingWhatsApp(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-twilio-notification', {
        body: {
          type: 'whatsapp',
          to: localPrefs.whatsapp_phone_number,
          message: '🧪 Test WhatsApp from ZeroHassle! If you received this, your WhatsApp notifications are working correctly.',
          notificationType: 'test',
        }
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success("Test WhatsApp sent successfully!");
    } catch (error) {
      console.error('[Test WhatsApp] Error:', error);
      toast.error(getErrorMessage(error, "Failed to send test WhatsApp"));
    } finally {
      setTestingWhatsApp(false);
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-8 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-5 w-5" />
          Notification Preferences
        </CardTitle>
        <CardDescription>
          Control how and when you receive push, email, SMS, and WhatsApp notifications
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {/* Email Notifications Section */}
        <Collapsible open={emailOpen} onOpenChange={setEmailOpen}>
          <CollapsibleTrigger className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-muted/50 transition-colors">
            <div className="flex items-center gap-3">
              <Mail className="h-4 w-4 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">Email notifications</p>
                <p className="text-xs text-muted-foreground">
                  {localPrefs.email_enabled ? "Enabled" : "Disabled"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={localPrefs.email_enabled}
                onCheckedChange={(checked) => {
                  setLocalPrefs(prev => ({ ...prev, email_enabled: checked }));
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", emailOpen && "rotate-180")} />
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            {localPrefs.email_enabled && (
              <div className="ml-7 space-y-4 pt-2">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Daily recap</Label>
                    <p className="text-xs text-muted-foreground">
                      Get a summary of all conversations each day
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.email_daily_recap}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, email_daily_recap: checked }))
                    }
                  />
                </div>

                {localPrefs.email_daily_recap && (
                  <div className="flex items-center gap-4">
                    <div className="space-y-1">
                      <Label className="text-xs">Send at</Label>
                      <Select
                        value={String(localPrefs.daily_recap_hour)}
                        onValueChange={(value) => 
                          setLocalPrefs(prev => ({ ...prev, daily_recap_hour: parseInt(value) }))
                        }
                      >
                        <SelectTrigger className="w-24">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Array.from({ length: 24 }, (_, i) => (
                            <SelectItem key={i} value={String(i)}>
                              {i.toString().padStart(2, '0')}:00
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Timezone</Label>
                      <Select
                        value={localPrefs.daily_recap_timezone}
                        onValueChange={(value) => 
                          setLocalPrefs(prev => ({ ...prev, daily_recap_timezone: value }))
                        }
                      >
                        <SelectTrigger className="w-48">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {COMMON_TIMEZONES.map((tz) => (
                            <SelectItem key={tz} value={tz}>
                              {tz.replace(/_/g, " ")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Human support requests</Label>
                    <p className="text-xs text-muted-foreground">
                      Immediate email when someone requests human help
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.email_human_support_requests}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, email_human_support_requests: checked }))
                    }
                  />
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* SMS Notifications Section */}
        <Collapsible open={smsOpen} onOpenChange={setSmsOpen}>
          <CollapsibleTrigger className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-muted/50 transition-colors border-t">
            <div className="flex items-center gap-3">
              <Phone className="h-4 w-4 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">SMS notifications</p>
                <p className="text-xs text-muted-foreground">
                  {localPrefs.sms_enabled ? "Enabled" : "Disabled"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={localPrefs.sms_enabled}
                onCheckedChange={(checked) => {
                  setLocalPrefs(prev => ({ ...prev, sms_enabled: checked }));
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", smsOpen && "rotate-180")} />
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            {localPrefs.sms_enabled && (
              <div className="ml-7 space-y-4 pt-2">
                <div className="space-y-2">
                  <Label className="text-xs">Phone number (E.164 format)</Label>
                  <div className="flex gap-2">
                    <Input
                      type="tel"
                      placeholder="+1234567890"
                      value={localPrefs.sms_phone_number}
                      onChange={(e) => 
                        setLocalPrefs(prev => ({ ...prev, sms_phone_number: e.target.value }))
                      }
                      className="w-48"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleTestSms}
                      disabled={testingSms || !localPrefs.sms_phone_number}
                    >
                      {testingSms ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Send className="h-3 w-3 mr-1" />
                          Test
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Include country code, e.g. +1 for US, +44 for UK
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">New support requests</Label>
                    <p className="text-xs text-muted-foreground">
                      SMS when someone requests human support
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.sms_new_requests}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, sms_new_requests: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">New messages</Label>
                    <p className="text-xs text-muted-foreground">
                      SMS for each new message (may incur high costs)
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.sms_new_messages}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, sms_new_messages: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Ticket updates</Label>
                    <p className="text-xs text-muted-foreground">
                      SMS when ticket status changes
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.sms_ticket_updates}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, sms_ticket_updates: checked }))
                    }
                  />
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* WhatsApp Notifications Section */}
        <Collapsible open={whatsappOpen} onOpenChange={setWhatsappOpen}>
          <CollapsibleTrigger className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-muted/50 transition-colors border-t">
            <div className="flex items-center gap-3">
              <MessageSquare className="h-4 w-4 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">WhatsApp notifications</p>
                <p className="text-xs text-muted-foreground">
                  {localPrefs.whatsapp_enabled ? "Enabled" : "Disabled"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={localPrefs.whatsapp_enabled}
                onCheckedChange={(checked) => {
                  setLocalPrefs(prev => ({ ...prev, whatsapp_enabled: checked }));
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", whatsappOpen && "rotate-180")} />
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            {localPrefs.whatsapp_enabled && (
              <div className="ml-7 space-y-4 pt-2">
                <div className="space-y-2">
                  <Label className="text-xs">WhatsApp number (E.164 format)</Label>
                  <div className="flex gap-2">
                    <Input
                      type="tel"
                      placeholder="+1234567890"
                      value={localPrefs.whatsapp_phone_number}
                      onChange={(e) => 
                        setLocalPrefs(prev => ({ ...prev, whatsapp_phone_number: e.target.value }))
                      }
                      className="w-48"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleTestWhatsApp}
                      disabled={testingWhatsApp || !localPrefs.whatsapp_phone_number}
                    >
                      {testingWhatsApp ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Send className="h-3 w-3 mr-1" />
                          Test
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Include country code, e.g. +1 for US, +44 for UK
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">New support requests</Label>
                    <p className="text-xs text-muted-foreground">
                      WhatsApp when someone requests human support
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.whatsapp_new_requests}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, whatsapp_new_requests: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">New messages</Label>
                    <p className="text-xs text-muted-foreground">
                      WhatsApp for each new message
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.whatsapp_new_messages}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, whatsapp_new_messages: checked }))
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-sm">Ticket updates</Label>
                    <p className="text-xs text-muted-foreground">
                      WhatsApp when ticket status changes
                    </p>
                  </div>
                  <Switch
                    checked={localPrefs.whatsapp_ticket_updates}
                    onCheckedChange={(checked) => 
                      setLocalPrefs(prev => ({ ...prev, whatsapp_ticket_updates: checked }))
                    }
                  />
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* Push Notification Settings */}
        <Collapsible open={pushOpen} onOpenChange={setPushOpen}>
          <CollapsibleTrigger className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-muted/50 transition-colors border-t">
            <div className="flex items-center gap-3">
              <Bell className="h-4 w-4 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">Push notifications</p>
                <p className="text-xs text-muted-foreground">
                  Browser & mobile push settings
                </p>
              </div>
            </div>
            <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", pushOpen && "rotate-180")} />
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            <div className="ml-7 space-y-4 pt-2">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="text-sm">First message only</Label>
                  <p className="text-xs text-muted-foreground">
                    Only notify on the first message in a new session
                  </p>
                </div>
                <Switch
                  checked={localPrefs.notify_first_message_only}
                  onCheckedChange={(checked) => 
                    setLocalPrefs(prev => ({ ...prev, notify_first_message_only: checked }))
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label className="flex items-center gap-2 text-sm">
                    <Package className="h-4 w-4" />
                    Bundle notifications
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Group multiple messages into a single notification
                  </p>
                </div>
                <Switch
                  checked={localPrefs.bundle_notifications}
                  onCheckedChange={(checked) => 
                    setLocalPrefs(prev => ({ ...prev, bundle_notifications: checked }))
                  }
                />
              </div>
              
              {localPrefs.bundle_notifications && (
                <div className="ml-6 space-y-2">
                  <Label className="text-xs">Bundle interval (minutes)</Label>
                  <Select
                    value={String(localPrefs.bundle_interval_minutes)}
                    onValueChange={(value) => 
                      setLocalPrefs(prev => ({ ...prev, bundle_interval_minutes: parseInt(value) }))
                    }
                  >
                    <SelectTrigger className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 min</SelectItem>
                      <SelectItem value="5">5 mins</SelectItem>
                      <SelectItem value="10">10 mins</SelectItem>
                      <SelectItem value="15">15 mins</SelectItem>
                      <SelectItem value="30">30 mins</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>

        {/* Quiet Hours */}
        <Collapsible open={quietHoursOpen} onOpenChange={setQuietHoursOpen}>
          <CollapsibleTrigger className="flex items-center justify-between w-full p-3 rounded-lg hover:bg-muted/50 transition-colors border-t">
            <div className="flex items-center gap-3">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">Quiet hours</p>
                <p className="text-xs text-muted-foreground">
                  {localPrefs.quiet_hours_enabled ? `${localPrefs.quiet_hours_start} - ${localPrefs.quiet_hours_end}` : "Disabled"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={localPrefs.quiet_hours_enabled}
                onCheckedChange={(checked) => {
                  setLocalPrefs(prev => ({ ...prev, quiet_hours_enabled: checked }));
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", quietHoursOpen && "rotate-180")} />
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            {localPrefs.quiet_hours_enabled && (
              <div className="ml-7 space-y-4 pt-2">
                <div className="flex items-center gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">From</Label>
                    <Input
                      type="time"
                      value={localPrefs.quiet_hours_start}
                      onChange={(e) => 
                        setLocalPrefs(prev => ({ ...prev, quiet_hours_start: e.target.value }))
                      }
                      className="w-28"
                    />
                  </div>
                  <span className="text-muted-foreground mt-5">to</span>
                  <div className="space-y-1">
                    <Label className="text-xs">Until</Label>
                    <Input
                      type="time"
                      value={localPrefs.quiet_hours_end}
                      onChange={(e) => 
                        setLocalPrefs(prev => ({ ...prev, quiet_hours_end: e.target.value }))
                      }
                      className="w-28"
                    />
                  </div>
                </div>
                
                <div className="space-y-1">
                  <Label className="text-xs">Timezone</Label>
                  <Select
                    value={localPrefs.quiet_hours_timezone}
                    onValueChange={(value) => 
                      setLocalPrefs(prev => ({ ...prev, quiet_hours_timezone: value }))
                    }
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COMMON_TIMEZONES.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz.replace(/_/g, " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* Save Button */}
        <div className="pt-4 border-t">
          <div className="flex items-center justify-between gap-4">
            {hasChanges && (
              <p className="text-sm text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                Unsaved changes
              </p>
            )}
            <Button 
              onClick={handleSave} 
              disabled={isSaving || !hasChanges}
              className={hasChanges ? "ml-auto" : "w-full"}
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Save Preferences
                </>
              )}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
