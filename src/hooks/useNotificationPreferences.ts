import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export interface NotificationPreferences {
  id?: string;
  user_id: string;
  widget_id: string | null;
  notify_first_message_only: boolean;
  bundle_notifications: boolean;
  bundle_interval_minutes: number;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  quiet_hours_timezone: string;
  // Email preferences
  email_enabled: boolean;
  email_daily_recap: boolean;
  email_human_support_requests: boolean;
  daily_recap_hour: number;
  daily_recap_timezone: string;
  // SMS preferences
  sms_enabled: boolean;
  sms_phone_number: string | null;
  sms_new_requests: boolean;
  sms_new_messages: boolean;
  sms_ticket_updates: boolean;
  // WhatsApp preferences
  whatsapp_enabled: boolean;
  whatsapp_phone_number: string | null;
  whatsapp_new_requests: boolean;
  whatsapp_new_messages: boolean;
  whatsapp_ticket_updates: boolean;
}

const DEFAULT_PREFERENCES: Omit<NotificationPreferences, "user_id"> = {
  widget_id: null,
  notify_first_message_only: false,
  bundle_notifications: false,
  bundle_interval_minutes: 5,
  quiet_hours_enabled: false,
  quiet_hours_start: "22:00",
  quiet_hours_end: "08:00",
  quiet_hours_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  // Email defaults
  email_enabled: true,
  email_daily_recap: true,
  email_human_support_requests: true,
  daily_recap_hour: 18,
  daily_recap_timezone: "Europe/Amsterdam",
  // SMS defaults
  sms_enabled: false,
  sms_phone_number: null,
  sms_new_requests: true,
  sms_new_messages: false,
  sms_ticket_updates: true,
  // WhatsApp defaults
  whatsapp_enabled: false,
  whatsapp_phone_number: null,
  whatsapp_new_requests: true,
  whatsapp_new_messages: false,
  whatsapp_ticket_updates: true,
};

export const useNotificationPreferences = () => {
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchPreferences = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setIsLoading(false);
        return;
      }

      // Always fetch the most recently updated "global" preferences.
      // NOTE: Some environments may have duplicate rows (no unique constraint on user_id,widget_id).
      // Using order+limit avoids maybeSingle() failing with "multiple rows".
      const { data, error } = await supabase
        .from("agent_notification_preferences")
        .select("*")
        .eq("user_id", user.id)
        .is("widget_id", null)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        setPreferences(data as NotificationPreferences);
      } else {
        setPreferences({
          ...DEFAULT_PREFERENCES,
          user_id: user.id,
        });
      }
    } catch (error) {
      console.error("[NotificationPreferences] Error fetching:", error);
      // Fail open (editable defaults) so the UI doesn't get stuck in a non-saveable state.
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          setPreferences({
            ...DEFAULT_PREFERENCES,
            user_id: user.id,
          });
        }
      } catch {
        // ignore
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const savePreferences = useCallback(async (newPrefs: Partial<NotificationPreferences>) => {
    setIsSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const normalizedSmsPhone =
        typeof newPrefs.sms_phone_number === "string"
          ? newPrefs.sms_phone_number.trim() || null
          : newPrefs.sms_phone_number ?? (typeof preferences?.sms_phone_number === "string" ? preferences.sms_phone_number : null);

      const normalizedWhatsappPhone =
        typeof newPrefs.whatsapp_phone_number === "string"
          ? newPrefs.whatsapp_phone_number.trim() || null
          : newPrefs.whatsapp_phone_number ?? (typeof preferences?.whatsapp_phone_number === "string" ? preferences.whatsapp_phone_number : null);

      const prefsToSave = {
        user_id: user.id,
        widget_id: null,
        notify_first_message_only: newPrefs.notify_first_message_only ?? preferences?.notify_first_message_only ?? false,
        bundle_notifications: newPrefs.bundle_notifications ?? preferences?.bundle_notifications ?? false,
        bundle_interval_minutes: newPrefs.bundle_interval_minutes ?? preferences?.bundle_interval_minutes ?? 5,
        quiet_hours_enabled: newPrefs.quiet_hours_enabled ?? preferences?.quiet_hours_enabled ?? false,
        quiet_hours_start: newPrefs.quiet_hours_start ?? preferences?.quiet_hours_start ?? "22:00",
        quiet_hours_end: newPrefs.quiet_hours_end ?? preferences?.quiet_hours_end ?? "08:00",
        quiet_hours_timezone: newPrefs.quiet_hours_timezone ?? preferences?.quiet_hours_timezone ?? "UTC",
        // Email preferences
        email_enabled: newPrefs.email_enabled ?? preferences?.email_enabled ?? true,
        email_daily_recap: newPrefs.email_daily_recap ?? preferences?.email_daily_recap ?? true,
        email_human_support_requests: newPrefs.email_human_support_requests ?? preferences?.email_human_support_requests ?? true,
        daily_recap_hour: newPrefs.daily_recap_hour ?? preferences?.daily_recap_hour ?? 18,
        daily_recap_timezone: newPrefs.daily_recap_timezone ?? preferences?.daily_recap_timezone ?? "Europe/Amsterdam",
        // SMS preferences
        sms_enabled: newPrefs.sms_enabled ?? preferences?.sms_enabled ?? false,
        sms_phone_number: normalizedSmsPhone,
        sms_new_requests: newPrefs.sms_new_requests ?? preferences?.sms_new_requests ?? true,
        sms_new_messages: newPrefs.sms_new_messages ?? preferences?.sms_new_messages ?? false,
        sms_ticket_updates: newPrefs.sms_ticket_updates ?? preferences?.sms_ticket_updates ?? true,
        // WhatsApp preferences
        whatsapp_enabled: newPrefs.whatsapp_enabled ?? preferences?.whatsapp_enabled ?? false,
        whatsapp_phone_number: normalizedWhatsappPhone,
        whatsapp_new_requests: newPrefs.whatsapp_new_requests ?? preferences?.whatsapp_new_requests ?? true,
        whatsapp_new_messages: newPrefs.whatsapp_new_messages ?? preferences?.whatsapp_new_messages ?? false,
        whatsapp_ticket_updates: newPrefs.whatsapp_ticket_updates ?? preferences?.whatsapp_ticket_updates ?? true,
      };

      // Update existing "latest" row when present; otherwise insert.
      // This avoids creating duplicate rows when there's no unique constraint.
      const { data: existing, error: existingError } = await supabase
        .from("agent_notification_preferences")
        .select("id")
        .eq("user_id", user.id)
        .is("widget_id", null)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingError) throw existingError;

      const { data, error } = existing?.id
        ? await supabase
            .from("agent_notification_preferences")
            .update(prefsToSave)
            .eq("id", existing.id)
            .select()
            .single()
        : await supabase
            .from("agent_notification_preferences")
            .insert(prefsToSave)
            .select()
            .single();

      if (error) throw error;

      setPreferences(data as NotificationPreferences);
      toast.success("Notification preferences saved");
      return true;
    } catch (error) {
      console.error("[NotificationPreferences] Error saving:", error);
      toast.error("Failed to save preferences");
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [preferences]);

  useEffect(() => {
    fetchPreferences();
  }, [fetchPreferences]);

  return {
    preferences,
    isLoading,
    isSaving,
    savePreferences,
    refresh: fetchPreferences,
  };
};
