/**
 * ZeroHassle Chat Widget Loader (build: 2026-05-26-1.3.2)
 * Optimized for minimal Core Web Vitals impact - deferred, non-blocking loading
 * 
 * Performance optimizations:
 * - Uses requestIdleCallback to load after main content
 * - Caches config in sessionStorage to reduce API calls
 * - Non-blocking CSS loading with print→all pattern
 * - No animations in loading indicator to reduce CPU
 * - Preconnect hints for faster API connections
 */
(function () {
  "use strict";

  // Defer all widget loading until page is interactive
  function initWhenReady() {
    // Use requestIdleCallback for truly non-blocking load, or setTimeout as fallback
    const scheduleLoad = window.requestIdleCallback || ((cb) => setTimeout(cb, 1000));
    
    scheduleLoad(function() {
      loadWidget();
    }, { timeout: 3000 }); // Max delay 3 seconds
  }

  // Get the current script element
  const currentScript = document.currentScript || document.querySelector("script[data-zerohassle-widget]");

  if (!currentScript) {
    console.error("ZeroHassle Chat: Could not find widget script tag");
    return;
  }

  const currentDomain = window.location.hostname;
  const configApiUrl = "https://kjldzmqbwizgdfikmkdi.supabase.co/functions/v1/get-widget-config";
  const loaderSrc = currentScript.src;
  const baseUrl = loaderSrc ? loaderSrc.substring(0, loaderSrc.lastIndexOf("/")) : "";
  
  // Add preconnect hint for Supabase API
  function addPreconnectHints() {
    const preconnect = document.createElement("link");
    preconnect.rel = "preconnect";
    preconnect.href = "https://kjldzmqbwizgdfikmkdi.supabase.co";
    preconnect.crossOrigin = "anonymous";
    document.head.appendChild(preconnect);
    
    // DNS prefetch as fallback for older browsers
    const dnsPrefetch = document.createElement("link");
    dnsPrefetch.rel = "dns-prefetch";
    dnsPrefetch.href = "https://kjldzmqbwizgdfikmkdi.supabase.co";
    document.head.appendChild(dnsPrefetch);
  }
  
  // Cache config in sessionStorage to avoid repeated API calls
  // v4: bumped after CSS-in-JS migration (1.2.8) — drops cached cssUrl entries
  const CACHE_KEY = `zh_widget_config_v10_${currentDomain}`;
  const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
  // Per-channel asset filenames. Bump CANARY independently to test, then promote.
  const WIDGET_ASSET_VERSION_CANARY = "1.4.2-canary.2";
  const WIDGET_ASSET_VERSION_LIVE   = "1.4.1-canary.1";

  function getCachedConfig() {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) {
        const { config, timestamp } = JSON.parse(cached);
        if (Date.now() - timestamp < CACHE_TTL) {
          return config;
        }
      }
    } catch (e) {}
    return null;
  }

  function setCachedConfig(config) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ config, timestamp: Date.now() }));
    } catch (e) {}
  }

  function getWidgetScriptUrl(widgetVersion) {
    const isCanary = widgetVersion === 'canary';
    const versionFolder = isCanary ? 'canary' : 'live';
    const assetVersion = isCanary ? WIDGET_ASSET_VERSION_CANARY : WIDGET_ASSET_VERSION_LIVE;
    return `${baseUrl}/${versionFolder}/zerohassle-chat-widget.${assetVersion}.js`;
  }

  function getWidgetCssUrl(widgetVersion) {
    const isCanary = widgetVersion === 'canary';
    const versionFolder = isCanary ? 'canary' : 'live';
    const assetVersion = isCanary ? WIDGET_ASSET_VERSION_CANARY : WIDGET_ASSET_VERSION_LIVE;
    return `${baseUrl}/${versionFolder}/zerohassle-chat-widget.${assetVersion}.css`;
  }

  // Preload CSS with low priority to not block rendering
  function preloadWidgetCss(config) {
    const cssUrl = config.cssUrl || getWidgetCssUrl(config.widgetVersion || 'stable');
    
    // Use preload hint first
    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "style";
    preload.href = cssUrl;
    document.head.appendChild(preload);
    
    // Then load stylesheet with print→all pattern for non-blocking
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = cssUrl;
    link.id = "zerohassle-widget-styles";
    link.media = "print"; // Load without blocking, then switch
    link.onload = function() { this.media = "all"; };
    document.head.appendChild(link);
  }

  async function fetchConfig() {
    // Check cache first
    const cached = getCachedConfig();
    if (cached) {
      console.log("ZeroHassle Chat: Using cached config");
      return cached;
    }

    try {
      const response = await fetch(configApiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: currentDomain }),
      });

      if (!response.ok) {
        throw new Error(`Config fetch failed: ${response.status}`);
      }

      const config = await response.json();

      if (!config.enabled) {
        console.log("ZeroHassle Chat: Widget disabled for this domain");
        return null;
      }

      setCachedConfig(config);
      return config;
    } catch (error) {
      console.error("ZeroHassle Chat: Config error", error);
      return null;
    }
  }

  // Lightweight loading indicator (no animation to reduce CPU impact on INP)
  function showLoadingIndicator(config) {
    const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
    const pos = (isMobile ? (config?.positionMobile || config?.position) : (config?.positionDesktop || config?.position)) || "bottom-right";
    const primaryColor = config?.primaryColor || "#F58220";

    const indicator = document.createElement("div");
    indicator.id = "zerohassle-loading";

    let placement = "";
    let size = "56px";
    let radius = "50%";
    let extra = "";

    if (pos === "right-edge-peek") {
      placement = "top: 56%; right: -24px;";
      size = "52px";
      extra = "padding-right: 18px;";
    } else if (pos === "bottom-right-above-cart") {
      placement = "right: 18px; bottom: 155px;";
      size = "48px";
    } else if (pos === "side-tab-right-center") {
      placement = "top: 50%; right: -28px; transform: translateY(-50%);";
      size = "64px";
      extra = "padding-left: 10px; justify-content: flex-start;";
    } else {
      placement = (pos.includes("bottom") ? "bottom: 24px;" : "top: 24px;") +
                  (pos.includes("right") ? "right: 24px;" : "left: 24px;");
    }

    indicator.style.cssText = `
      position: fixed;
      ${placement}
      width: ${size};
      height: ${size};
      background: ${primaryColor};
      border-radius: ${radius};
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      z-index: 9999;
      cursor: pointer;
      opacity: 0.85;
      ${extra}
    `;

    indicator.innerHTML = `
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
    `;

    document.body.appendChild(indicator);
    return indicator;
  }

  function removeLoadingIndicator(indicator) {
    if (indicator?.parentNode) {
      indicator.parentNode.removeChild(indicator);
    }
  }

  async function loadWidget() {
    const config = await fetchConfig();

    if (!config) {
      return;
    }

    const loadingIndicator = showLoadingIndicator(config);

    // CSS is NOT preloaded here — deferred until visitor clicks the bubble
    // This prevents Tailwind utility classes from leaking into host page

    const widgetScriptUrl = getWidgetScriptUrl(config.widgetVersion || 'stable');

    // Load script with defer behavior
    const script = document.createElement("script");
    script.src = widgetScriptUrl;
    script.async = true;

    script.onload = function () {
      removeLoadingIndicator(loadingIndicator);

      if (window.ZeroHassleChat?.init) {
        try {
          window.ZeroHassleChat.init(config);
        } catch (error) {
          console.error("ZeroHassle Chat: Init error", error);
        }
      } else {
        console.error("ZeroHassle Chat: Widget not found after load");
      }
    };

    script.onerror = function () {
      removeLoadingIndicator(loadingIndicator);
      console.error("ZeroHassle Chat: Failed to load widget");
    };

    document.head.appendChild(script);
  }

  // Add preconnect hints immediately for faster API connections
  addPreconnectHints();

  // Start loading after page is interactive
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWhenReady);
  } else {
    initWhenReady();
  }
})();
