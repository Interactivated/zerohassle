import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface PushSubscriptionState {
  isSupported: boolean;
  isSubscribed: boolean;
  permission: NotificationPermission | "default";
  isLoading: boolean;
}

export const usePushNotifications = () => {
  const [state, setState] = useState<PushSubscriptionState>({
    isSupported: false,
    isSubscribed: false,
    permission: "default",
    isLoading: true,
  });

  // Check if push notifications are supported
  const checkSupport = useCallback(() => {
    const isSupported = 
      "serviceWorker" in navigator && 
      "PushManager" in window && 
      "Notification" in window;
    
    return isSupported;
  }, []);

  // Check current subscription status
  const checkSubscription = useCallback(async () => {
    if (!checkSupport()) {
      setState((prev) => ({ ...prev, isSupported: false, isLoading: false }));
      return;
    }

    try {
      const permission = Notification.permission;

      // Prefer an existing registration (works earlier than `ready` in some PWAs)
      const registration =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.ready);

      const existingSubscription = await registration.pushManager.getSubscription();
      let isSubscribed = !!existingSubscription;

      // If permission is granted but subscription is missing, try to silently re-subscribe
      if (!isSubscribed && permission === "granted") {
        console.log("[Push] Permission granted but no SW subscription; attempting silent re-subscribe");

        const {
          data: { session },
        } = await supabase.auth.getSession();

        const user = session?.user;
        if (user) {
          const { data: configData, error: configError } = await supabase.functions.invoke(
            "get-vapid-public-key"
          );

          if (!configError && configData?.vapidPublicKey) {
            const vapidPublicKey = urlBase64ToUint8Array(configData.vapidPublicKey);

            const newSubscription = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: vapidPublicKey as BufferSource,
            });

            const subscriptionJson = newSubscription.toJSON();
            const p256dh = subscriptionJson.keys?.p256dh || "";
            const auth = subscriptionJson.keys?.auth || "";

            // Delete existing subscriptions for this user first, then insert fresh
            await supabase
              .from("push_subscriptions")
              .delete()
              .eq("user_id", user.id);

            const { error: dbError } = await supabase
              .from("push_subscriptions")
              .insert({
                user_id: user.id,
                endpoint: newSubscription.endpoint,
                p256dh,
                auth,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              });

            if (!dbError) {
              isSubscribed = true;
              console.log("[Push] Silent re-subscribe successful for user:", user.id);
            } else {
              console.error("[Push] Silent re-subscribe DB insert failed:", dbError);
            }
          } else {
            console.error("[Push] Silent re-subscribe failed to fetch VAPID key", configError);
          }
        }
      }

      setState({
        isSupported: true,
        isSubscribed,
        permission,
        isLoading: false,
      });
    } catch (error) {
      console.error("[Push] Error checking subscription:", error);
      const permission = Notification.permission;
      setState({
        isSupported: true,
        isSubscribed: permission === "granted",
        permission,
        isLoading: false,
      });
    }
  }, [checkSupport]);

  // Subscribe to push notifications
  const subscribe = useCallback(async (): Promise<boolean> => {
    setState(prev => ({ ...prev, isLoading: true }));

    try {
      const currentPermission = Notification.permission;

      // If the user previously blocked notifications, the browser will never show the prompt again.
      if (currentPermission === "denied") {
        toast.error("Notifications are blocked. Enable them in your browser settings.");
        setState((prev) => ({ ...prev, permission: "denied", isLoading: false }));
        return false;
      }

      // Only request permission when it's still undecided.
      const permission =
        currentPermission === "default"
          ? await Notification.requestPermission()
          : currentPermission;

      if (permission !== "granted") {
        toast.error("Notification permission denied");
        setState((prev) => ({ ...prev, permission, isLoading: false }));
        return false;
      }

      // Get VAPID public key from edge function
      const { data: configData, error: configError } = await supabase.functions.invoke(
        "get-vapid-public-key"
      );

      if (configError || !configData?.vapidPublicKey) {
        throw new Error("Failed to get VAPID public key");
      }

      // Convert VAPID key to Uint8Array
      const vapidPublicKey = urlBase64ToUint8Array(configData.vapidPublicKey);

      // Get service worker registration
      const registration = await navigator.serviceWorker.ready;

      // Subscribe to push
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidPublicKey as BufferSource,
      });

      // Get current user via session (more reliable on PWA)
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        throw new Error("User not authenticated");
      }
      const user = session.user;

      // Extract subscription keys
      const subscriptionJson = subscription.toJSON();
      const p256dh = subscriptionJson.keys?.p256dh || "";
      const auth = subscriptionJson.keys?.auth || "";

      // Store subscription in database - delete any existing for this user first to avoid conflicts
      // Then insert fresh (more reliable than upsert for different endpoint scenarios)
      const { error: deleteError } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("user_id", user.id);
      
      if (deleteError) {
        console.error("[Push] Error deleting old subscriptions:", deleteError);
        // Continue anyway - we still want to try inserting
      }

      const { error: insertError } = await supabase
        .from("push_subscriptions")
        .insert({
          user_id: user.id,
          endpoint: subscription.endpoint,
          p256dh,
          auth,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });

      if (insertError) {
        console.error("[Push] Error inserting subscription:", insertError);
        throw insertError;
      }
      
      console.log("[Push] Subscription saved successfully for user:", user.id);

      setState({
        isSupported: true,
        isSubscribed: true,
        permission: "granted",
        isLoading: false,
      });

      toast.success("Push notifications enabled!");
      return true;
    } catch (error) {
      console.error("[Push] Error subscribing:", error);
      toast.error("Failed to enable push notifications");
      setState(prev => ({ ...prev, isLoading: false }));
      return false;
    }
  }, []);

  // Unsubscribe from push notifications
  const unsubscribe = useCallback(async (): Promise<boolean> => {
    setState(prev => ({ ...prev, isLoading: true }));

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        // Remove from database first
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const user = session.user;
          await supabase
            .from("push_subscriptions")
            .delete()
            .eq("user_id", user.id)
            .eq("endpoint", subscription.endpoint);
        }

        // Unsubscribe from push
        await subscription.unsubscribe();
      }

      setState(prev => ({
        ...prev,
        isSubscribed: false,
        isLoading: false,
      }));

      toast.success("Push notifications disabled");
      return true;
    } catch (error) {
      console.error("[Push] Error unsubscribing:", error);
      toast.error("Failed to disable push notifications");
      setState(prev => ({ ...prev, isLoading: false }));
      return false;
    }
  }, []);

  // Initialize on mount
  useEffect(() => {
    checkSubscription();
  }, [checkSubscription]);

  return {
    ...state,
    subscribe,
    unsubscribe,
    refresh: checkSubscription,
  };
};

// Helper function to convert VAPID key
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}
