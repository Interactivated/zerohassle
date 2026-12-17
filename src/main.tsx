import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Global error handler for uncaught errors (helps diagnose chunk load failures)
window.addEventListener("error", (event) => {
  const message = event.message?.toLowerCase() || "";
  if (
    message.includes("failed to fetch dynamically imported module") ||
    message.includes("loading chunk") ||
    message.includes("loading css chunk")
  ) {
    console.error("[Global] Chunk load failure detected:", event.message);
  }
});

// Global handler for unhandled promise rejections
window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason?.message?.toLowerCase() || String(event.reason).toLowerCase();
  if (
    reason.includes("failed to fetch dynamically imported module") ||
    reason.includes("loading chunk")
  ) {
    console.error("[Global] Async chunk load failure:", event.reason);
  }
});

// Register service worker with update detection
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      
      // Listen for updates
      registration.addEventListener("updatefound", () => {
        const newWorker = registration.installing;
        if (!newWorker) return;

        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            // New service worker is installed and waiting
            console.log("[SW] New version available");
            
            // Show update notification (simple approach - could be enhanced with toast)
            if (confirm("A new version is available. Reload to update?")) {
              newWorker.postMessage({ type: "SKIP_WAITING" });
            }
          }
        });
      });

      // Reload when the new SW takes control
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
      
      // Listen for OPEN_SESSION messages from service worker (notification click fallback)
      // Guard against duplicate navigations which can cause repeated toasts/join actions.
      let lastOpenSessionTarget: string | null = null;
      let lastOpenSessionAt = 0;

      navigator.serviceWorker.addEventListener("message", (event) => {
        console.log("[SW Message] Received:", event.data);
        if (event.data?.type === "OPEN_SESSION") {
          const { sessionId, conversationId } = event.data;
          let targetPath = "/support-dashboard";
          if (sessionId) {
            targetPath += `?session=${sessionId}`;
            if (conversationId) {
              targetPath += `&conversation=${conversationId}`;
            }
          }

          const targetUrl = new URL(targetPath, window.location.origin).href;
          const now = Date.now();

          // Ignore if we're already on the target URL
          if (window.location.href === targetUrl) return;

          // Ignore rapid duplicates
          if (lastOpenSessionTarget === targetUrl && now - lastOpenSessionAt < 2000) return;

          lastOpenSessionTarget = targetUrl;
          lastOpenSessionAt = now;

          console.log("[SW Message] Navigating to:", targetPath);
          // Use location.assign for reliable navigation even if React Router isn't ready
          window.location.assign(targetUrl);
        }
      });
    } catch (error) {
      console.error("[SW] Registration failed:", error);
    }
  });
}

createRoot(document.getElementById("root")!).render(<App />);
