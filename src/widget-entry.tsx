import React, { useState, useCallback, useEffect, lazy, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WidgetLauncher } from "./components/widget/WidgetLauncher";
// Compiled Tailwind/utility CSS is bundled into the JS as a string via Vite's
// `?inline` query. We never import index.css normally because that would let
// Vite emit/auto-inject base styles into the host page. Instead we inject the
// raw text at runtime through `scopeWidgetCss()` which strips preflight,
// prefixes selectors with `#zerohassle-chat-widget`, and re-scopes design
// tokens. Result: widget always has full styling, host page is untouched, and
// no separate `.css` HTTP request is ever made.
import widgetCssRaw from "./index.css?inline";
// atlas-dark theme stylesheet — injected ONLY when widgetVariant === 'atlas-dark'.
import atlasDarkCss from "./widget/atlas-dark.css?inline";

const ATLAS_DEFAULT_ACCENT = "#2363d1";
const LEGACY_ACCENT = "#1e3a8a";
/** Accent for atlas-dark: owner's primary_color unless it is the legacy navy. */
const resolveAtlasAccent = (c?: string) =>
  c && c.trim().toLowerCase() !== LEGACY_ACCENT ? c : ATLAS_DEFAULT_ACCENT;

// Lazy-load the heavy ChatWidget only when the visitor clicks the launcher
const ChatWidget = lazy(() =>
  import("./components/ChatWidget").then((m) => ({ default: m.ChatWidget }))
);
const Toaster = lazy(() =>
  import("./components/ui/toaster").then((m) => ({ default: m.Toaster }))
);

// Widget version identifier - update this when making changes
const WIDGET_VERSION = "1.3.2";
const WIDGET_BUILD_TIME = "2026-05-26T10:00:00Z";

console.log(
  `%c[ZeroHassle Chat Widget] v${WIDGET_VERSION} (built: ${WIDGET_BUILD_TIME})`,
  "color: #F58220; font-weight: bold;"
);

export interface QuickHelpTileConfig {
  id: string;
  label: string;
  prompt: string;
  enabled: boolean;
  order: number;
}

export interface ZeroHassleChatConfig {
  supabaseUrl: string;
  supabaseKey: string;
  widgetId?: string;
  primaryColor?: string;
  position?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "side-tab-right-center" | "bottom-right-above-cart" | "right-edge-peek";
  positionDesktop?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "side-tab-right-center" | "bottom-right-above-cart" | "right-edge-peek";
  positionMobile?: "bottom-right" | "bottom-left" | "top-right" | "top-left" | "side-tab-right-center" | "bottom-right-above-cart" | "right-edge-peek";
  greeting?: string;
  autoOpen?: boolean;
  openDelay?: number;
  cssUrl?: string;
  widgetTitle?: string;
  welcomeMessage?: string;
  supportOnline?: boolean;
  supportHours?: string;
  quickHelpTiles?: QuickHelpTileConfig[];
  widgetVariant?: "bubble" | "pill" | "text-bar" | "dark-minimal" | "atlas-dark";
  widgetFont?: string | null;
  ownerPlanFeatures?: {
    can_contact_human: boolean;
    has_advanced_support: boolean;
    plan_type: string;
  };
  ticketsEnabled?: boolean;
  multiChatEnabled?: boolean;
  launcherEmoji?: string;
  defaultLanguage?: string;
  uiStrings?: {
    inputPlaceholder?: string;
    inputUploading?: string;
    inputListening?: string;
  };
  widgetVersion?: string;
  humanHandoffEnabled?: boolean;
  whiteLabel?: boolean;
  brandName?: string;
  privacyUrl?: string | null;
  termsUrl?: string | null;
  brandDisclosure?: 'hidden' | 'on_request' | 'open';
}

/**
 * Root component that renders the lightweight launcher first,
 * then lazy-loads the full ChatWidget when the visitor clicks.
 */
const WidgetRoot = ({ config, loadCss }: { config: ZeroHassleChatConfig; loadCss: () => Promise<void> }) => {
  const [activated, setActivated] = useState(false);

  // Resolve breakpoint-aware launcher position
  const [isMobileVp, setIsMobileVp] = useState<boolean>(
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsMobileVp(window.innerWidth < 1024);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const legacy = config.position || "bottom-right";
  const launcherPosition = isMobileVp
    ? (config.positionMobile || legacy)
    : (config.positionDesktop || legacy);

  // ChatWidget (activated panel) only supports the legacy 4-corner positions.
  // Side-tab is launcher-only — open the panel anchored bottom-right by default.
  type LegacyPos = "bottom-right" | "bottom-left" | "top-right" | "top-left";
  const isLegacyPos = (p: string): p is LegacyPos =>
    p === "bottom-right" || p === "bottom-left" || p === "top-right" || p === "top-left";
  const panelPosition: LegacyPos = isLegacyPos(launcherPosition) ? launcherPosition : "bottom-right";

  const isAtlas = config.widgetVariant === "atlas-dark";
  const primaryColor = isAtlas ? resolveAtlasAccent(config.primaryColor) : (config.primaryColor || "#F58220");
  // atlas-dark uses the host's Inter / Space Grotesk via CSS — never request a web font.
  const widgetFont = isAtlas ? null : config.widgetFont;

  const handleOpen = useCallback(() => {
    // Load CSS only when the visitor clicks the bubble
    loadCss();
    setActivated(true);
  }, [loadCss]);

  // Before activation: render only the tiny launcher button
  if (!activated) {
    return (
      <WidgetLauncher
        primaryColor={primaryColor}
        position={launcherPosition}
        widgetVariant={isAtlas ? "dark-minimal" : ((config.widgetVariant || "bubble") as "bubble" | "pill" | "text-bar" | "dark-minimal")}
        theme={isAtlas ? "atlas-dark" : undefined}
        widgetFont={widgetFont}
        openDelay={config.openDelay}
        onOpen={handleOpen}
      />
    );
  }

  // After activation: render the full widget (starts open)
  return (
    <Suspense fallback={null}>
      <ChatWidget
        supabaseUrl={config.supabaseUrl}
        supabaseKey={config.supabaseKey}
        widgetId={config.widgetId}
        primaryColor={primaryColor}
        position={panelPosition}
        launcherPosition={launcherPosition}
        greeting={config.greeting}
        autoOpen={true}
        openDelay={0}
        widgetTitle={config.widgetTitle}
        welcomeMessage={config.welcomeMessage}
        supportOnline={config.supportOnline}
        supportHours={config.supportHours}
        quickHelpTiles={config.quickHelpTiles}
        widgetVariant={config.widgetVariant || "bubble"}
        widgetFont={widgetFont}
        ownerPlanFeatures={config.ownerPlanFeatures}
        ticketsEnabled={config.ticketsEnabled !== false}
        multiChatEnabled={config.multiChatEnabled !== false}
        launcherEmoji={config.launcherEmoji}
        defaultLanguage={config.defaultLanguage}
        uiStrings={config.uiStrings}
        widgetVersion={config.widgetVersion}
        humanHandoffEnabled={config.humanHandoffEnabled !== false}
        whiteLabel={config.whiteLabel === true}
        brandName={config.brandName}
        privacyUrl={config.privacyUrl}
        termsUrl={config.termsUrl}
      />
      <Toaster />
    </Suspense>
  );
};

class ZeroHassleChatWidget {
  private container: HTMLDivElement | null = null;
  private shadowRoot: ShadowRoot | null = null;
  private root: Root | null = null;
  private initialized = false;
  private test = false;

  async init(config: ZeroHassleChatConfig) {
    if (!config.supabaseUrl || !config.supabaseKey) {
      console.error("ZeroHassle Chat: supabaseUrl and supabaseKey are required");
      return;
    }

    // Prevent multiple initializations
    if (this.initialized) {
      console.warn("ZeroHassle Chat: Widget is already initialized. Skipping.");
      return;
    }

    // Create container
    this.container = document.createElement("div");
    this.container.id = "zerohassle-chat-widget";
    this.container.style.zIndex = "2147483647";
    this.container.style.pointerEvents = "none";
    this.container.style.position = "fixed";
    this.container.style.inset = "0";

    // atlas-dark: tag the container and inject its small scoped stylesheet up
    // front so the launcher is themed on first paint. Other variants skip this.
    if (config.widgetVariant === "atlas-dark") {
      this.container.setAttribute("data-zh-theme", "atlas-dark");
      this.container.style.setProperty("--zh-accent-override", resolveAtlasAccent(config.primaryColor));
      const atlasStyle = document.createElement("style");
      atlasStyle.setAttribute("data-zerohassle-theme", "atlas-dark");
      atlasStyle.textContent = atlasDarkCss;
      document.head.appendChild(atlasStyle);
    }

    // Create root element
    const rootElement = document.createElement("div");
    rootElement.id = "widget-root";
    // Ensure pointer events work inside the widget even though the
    // container wrapper has pointer-events: none (to not block host page)
    rootElement.style.pointerEvents = "auto";
    this.container.appendChild(rootElement);

    // CSS injection is deferred until the visitor clicks the launcher, so the
    // ~30–60 KB style block never touches the host page until needed.
    let cssLoaded = false;
    const loadCss = async () => {
      if (cssLoaded) return;
      cssLoaded = true;
      await this.loadStyles(document);
    };

    // Append to body
    document.body.appendChild(this.container);

    // Defensive event isolation: stop widget-originated events from
    // bubbling up to host-page delegated handlers (e.g. flip-cards,
    // global click listeners, focus traps). Capture phase ensures host
    // listeners on document/window never see these events.
    const stopProp = (e: Event) => e.stopPropagation();
    const isolatedEvents: Array<keyof DocumentEventMap> = [
      "click", "mousedown", "mouseup", "pointerdown", "pointerup",
      "touchstart", "touchend", "focusin", "focusout",
    ];
    isolatedEvents.forEach((evt) => {
      this.container!.addEventListener(evt, stopProp, false);
    });

    // Render the lightweight launcher (full widget loads lazily on click)
    this.root = createRoot(rootElement);
    this.root.render(
      <React.StrictMode>
        <WidgetRoot config={config} loadCss={loadCss} />
      </React.StrictMode>
    );

    this.initialized = true;
  }

  private async loadStyles(target: Document | ShadowRoot) {
    // Defensive reset: PREPENDED to widget CSS so host page rules
    // (e.g. `button { width: 100% }`, `* { box-sizing: content-box }`,
    // container `overflow: hidden`, custom font on body) cannot deform
    // the widget on customer sites with their own design systems.
    // Scoped strictly to the widget container so the host page is unaffected.
    const defensiveReset = `
      #zerohassle-chat-widget,
      #zerohassle-chat-widget *,
      #zerohassle-chat-widget *::before,
      #zerohassle-chat-widget *::after {
        box-sizing: border-box !important;
        font-family: inherit;
        line-height: normal;
        text-transform: none;
        letter-spacing: normal;
        text-indent: 0;
        text-shadow: none;
        word-spacing: normal;
        text-align: start;
        vertical-align: baseline;
      }
      /* Block host-page ::before / ::after content (e.g. counter() or attr())
         from leaking into the widget. Hosts using Tailwind Typography or list
         counters were causing stray "0" markers above message bubbles. */
      #zerohassle-chat-widget *::before,
      #zerohassle-chat-widget *::after {
        content: none !important;
        counter-reset: none !important;
        counter-increment: none !important;
      }

      #zerohassle-chat-widget {
        overscroll-behavior: contain;
        touch-action: manipulation;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
        font-size: 14px;
        color: hsl(var(--foreground, 230 20% 12%));
        contain: layout paint style;
        isolation: isolate;
        transform: translateZ(0);
      }
      /* Neutralize host resets that stretch our buttons/inputs full-width */
      #zerohassle-chat-widget button,
      #zerohassle-chat-widget input,
      #zerohassle-chat-widget textarea,
      #zerohassle-chat-widget select {
        width: auto;
        min-width: 0;
        max-width: none;
        height: auto;
        min-height: 0;
        max-height: none;
        background: transparent;
        border: 0;
        font: inherit;
        color: inherit;
      }
      /* Host sites often set img { max-width: 100% } — keep it, but
         also reset display so our avatars/icons don't get baseline gaps */
      #zerohassle-chat-widget img,
      #zerohassle-chat-widget svg {
        display: block;
        max-width: 100%;
        height: auto;
      }
    `;

    // Critical override styles injected regardless of CSS source.
    // These ensure pointer-events work on links and prevent scroll layout shifts.
    const criticalOverrides = `
      #zerohassle-chat-widget { pointer-events: none !important; }
      #zerohassle-chat-widget #widget-root { pointer-events: auto !important; }
      #zerohassle-chat-widget [data-radix-scroll-area-viewport] { overflow-anchor: none !important; }
    `;

    // Use the CSS that was bundled into the JS at build time. We intentionally
    // do NOT fetch an external `.css` file — there is no separate file, and
    // requesting one wastes a round-trip and produces a 404 on customer sites.
    let cssBody: string;
    try {
      cssBody = this.scopeWidgetCss(widgetCssRaw || "");
    } catch (e) {
      console.warn("[ZeroHassle] Failed to scope widget CSS, using critical fallback", e);
      cssBody = this.getCriticalStyles();
    }
    if (!cssBody || cssBody.length < 100) {
      // Defensive: if the bundled CSS is empty for any reason, fall back to
      // the minimal critical-styles block so the launcher remains usable.
      cssBody = this.getCriticalStyles();
    }

    const style = document.createElement("style");
    style.setAttribute("data-zerohassle-widget", "true");
    // Order matters: defensive reset FIRST so widget CSS can override it,
    // then scoped widget CSS, then critical overrides last.
    style.textContent = defensiveReset + cssBody + criticalOverrides;
    if (target === document) {
      document.head.appendChild(style);
    } else {
      target.appendChild(style);
    }
  }

  /**
   * Strip Tailwind's base/preflight layer that pollutes the host page
   * (`:root`, `html`, `body`, `*` resets, element resets, `::selection`).
   * Keep only utility classes + component styles, and re-scope CSS
   * variables under `#zerohassle-chat-widget` so the widget still works.
   */
  private scopeWidgetCss(css: string): string {
    // 1. Find where utility classes begin (first .sr-only or .pointer-events)
    const utilityStart = css.indexOf(".sr-only");
    if (utilityStart <= 0) return css; // safety: return unmodified

    // 2. Extract :root CSS variables and scope them to the widget container
    let scopedVars = "";
    const rootIdx = css.indexOf(":root{");
    if (rootIdx >= 0) {
      let depth = 0;
      let end = rootIdx + 5;
      for (let i = end; i < css.length; i++) {
        if (css[i] === "{") depth++;
        if (css[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
      }
      const rootBody = css.substring(rootIdx + 6, end);
      scopedVars += `#zerohassle-chat-widget{${rootBody}} `;
    }

    // 3. Extract .dark theme variables and scope them
    const darkIdx = css.indexOf(".dark{");
    if (darkIdx >= 0) {
      let depth = 0;
      let end = darkIdx + 5;
      for (let i = end; i < css.length; i++) {
        if (css[i] === "{") depth++;
        if (css[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
      }
      const darkBody = css.substring(darkIdx + 6, end);
      scopedVars += `.dark #zerohassle-chat-widget{${darkBody}} `;
    }

    // 4. Scope the utility/component layer so it cannot match host page
    const utilities = css.substring(utilityStart);
    const scopedUtilities = this.prefixSelectors(utilities, "#zerohassle-chat-widget");

    return scopedVars + scopedUtilities;
  }

  /**
   * Prefix every top-level selector in `css` with `prefix `.
   * Recurses into @media / @supports blocks. Leaves @keyframes / @font-face
   * and other @-rules without selector lists untouched.
   */
  private prefixSelectors(css: string, prefix: string): string {
    let out = "";
    let i = 0;
    const n = css.length;

    const skipWhitespace = () => { while (i < n && /\s/.test(css[i])) i++; };

    while (i < n) {
      skipWhitespace();
      if (i >= n) break;

      // @-rule
      if (css[i] === "@") {
        // Read at-rule name
        const nameStart = i;
        while (i < n && /[^\s{;]/.test(css[i])) i++;
        const name = css.substring(nameStart + 1, i).toLowerCase();
        // Read prelude up to { or ;
        const preludeStart = i;
        while (i < n && css[i] !== "{" && css[i] !== ";") i++;
        const prelude = css.substring(preludeStart, i);

        if (i < n && css[i] === ";") {
          out += css.substring(nameStart, i + 1);
          i++;
          continue;
        }
        if (i >= n) break;
        // i is at '{'
        const blockStart = i + 1;
        let depth = 1;
        let j = blockStart;
        while (j < n && depth > 0) {
          if (css[j] === "{") depth++;
          else if (css[j] === "}") depth--;
          if (depth === 0) break;
          j++;
        }
        const inner = css.substring(blockStart, j);

        // Recurse for nested-rule at-rules; leave keyframes/font-face/page alone
        const recurseInto = ["media", "supports", "container", "layer", "document"];
        const newInner = recurseInto.includes(name)
          ? this.prefixSelectors(inner, prefix)
          : inner;

        out += css.substring(nameStart, blockStart) + newInner + "}";
        i = j + 1;
        continue;
      }

      // Regular rule: read selector list up to '{'
      const selStart = i;
      while (i < n && css[i] !== "{" && css[i] !== "}") i++;
      if (i >= n || css[i] === "}") {
        // Stray content; emit as-is and stop
        out += css.substring(selStart, i);
        if (i < n) { out += css[i]; i++; }
        continue;
      }
      const selectorList = css.substring(selStart, i).trim();
      const blockStart = i + 1;
      let depth = 1;
      let j = blockStart;
      while (j < n && depth > 0) {
        if (css[j] === "{") depth++;
        else if (css[j] === "}") depth--;
        if (depth === 0) break;
        j++;
      }
      const body = css.substring(blockStart, j);

      const scopedList = selectorList
        .split(",")
        .map((s) => {
          const sel = s.trim();
          if (!sel) return "";
          // Skip selectors that already contain our scope, or target document roots
          if (
            sel.startsWith(prefix) ||
            sel.startsWith(":root") ||
            sel === "html" ||
            sel === "body" ||
            sel === "*" ||
            sel.startsWith("html ") ||
            sel.startsWith("body ") ||
            sel.startsWith("from") || // keyframe stop (defensive)
            sel.startsWith("to") ||
            /^\d/.test(sel) // keyframe percentage
          ) {
            return sel;
          }
          return `${prefix} ${sel}`;
        })
        .filter(Boolean)
        .join(",");

      out += `${scopedList}{${body}}`;
      i = j + 1;
    }

    return out;
  }

  private getCriticalStyles(): string {
    return `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      :host {
        --background: 220 25% 98%; --foreground: 230 20% 12%;
        --primary: 237 83% 28%; --primary-foreground: 0 0% 100%;
        --radius: 0.75rem;
        position: fixed; z-index: 999999 !important;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }
      #widget-root {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        position: relative; z-index: 999999 !important;
        pointer-events: auto !important;
      }
      /* Only the fixed transparent overlay itself is non-interactive */
      #zerohassle-chat-widget { pointer-events: none !important; }
      #zerohassle-chat-widget #widget-root { pointer-events: auto !important; }
      /* Prevent layout shifts in scroll area */
      [data-radix-scroll-area-viewport] { overflow-anchor: none !important; }
      .fixed { position: fixed !important; z-index: 999999 !important; }
      .bottom-6 { bottom: 1.5rem; } .right-6 { right: 1.5rem; }
      .left-6 { left: 1.5rem; } .top-6 { top: 1.5rem; }
      .rounded-full { border-radius: 9999px; }
      .shadow-lg { box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1); }
      button { border: none; background: none; cursor: pointer; font-family: inherit; }
      button:focus { outline: 2px solid transparent; outline-offset: 2px; }
      [role="dialog"], [data-radix-dialog-overlay], [data-radix-dialog-content] { z-index: 999999 !important; }
    `;
  }

  // NOTE: getWidgetCssUrl() removed in 1.2.8 — CSS is now bundled inside the
  // JS via Vite's `?inline` import, so no external `.css` file exists.

  destroy() {
    if (this.root) {
      this.root.unmount();
    }
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    this.container = null;
    this.shadowRoot = null;
    this.root = null;
    this.initialized = false;
  }

  open() {
    console.log("Open chat");
  }

  close() {
    console.log("Close chat");
  }
}

// Create singleton instance
const widgetInstance = new ZeroHassleChatWidget();

// Expose to window
declare global {
  interface Window {
    ZeroHassleChat: {
      init: (config: ZeroHassleChatConfig) => void;
      destroy: () => void;
      open: () => void;
      close: () => void;
    };
  }
}

window.ZeroHassleChat = {
  init: (config: ZeroHassleChatConfig) => widgetInstance.init(config),
  destroy: () => widgetInstance.destroy(),
  open: () => widgetInstance.open(),
  close: () => widgetInstance.close(),
};

export default widgetInstance;
