/**
 * WidgetLauncher – ultra-lightweight launcher button.
 * Renders only the floating icon/pill/bar; the full ChatWidget is NOT loaded
 * until the visitor clicks it, keeping Core Web Vitals impact near zero.
 *
 * IMPORTANT: All shape-critical CSS (border-radius, aspect-ratio, flex
 * centering, width/height, overflow, shadow) is set via inline styles so the
 * launcher renders correctly BEFORE the widget Tailwind CSS bundle is
 * injected (CSS is deferred until the visitor clicks). Without this, the
 * unstyled <button> would briefly appear as a rectangle on first paint.
 */
import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { MessageCircle, ChevronDown, ChevronLeft } from "lucide-react";

export type LauncherPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "side-tab-right-center"
  | "bottom-right-above-cart"
  | "right-edge-peek";

export interface WidgetLauncherProps {
  primaryColor: string;
  position: LauncherPosition;
  widgetVariant: "bubble" | "pill" | "text-bar" | "dark-minimal";
  /** Optional theme hook; only "atlas-dark" adds a styling attribute. */
  theme?: string;
  widgetFont?: string | null;
  openDelay?: number;
  launcherEmoji?: string;
  onOpen: () => void;
}

const BUBBLE_SIZE = 56;

export const WidgetLauncher = ({
  primaryColor,
  position,
  widgetVariant,
  theme,
  widgetFont,
  openDelay = 0,
  launcherEmoji,
  onOpen,
}: WidgetLauncherProps) => {
  const [visible, setVisible] = useState(openDelay <= 0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragThreshold = 5;

  // Delay visibility
  useEffect(() => {
    if (openDelay > 0) {
      const timer = setTimeout(() => setVisible(true), openDelay);
      return () => clearTimeout(timer);
    }
  }, [openDelay]);

  // Track viewport width so desktop/tablet/mobile branches re-render on resize
  const [vw, setVw] = useState<number>(
    typeof window !== "undefined" ? window.innerWidth : 1280
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const isSideTab = position === "side-tab-right-center";
  const isAboveCart = position === "bottom-right-above-cart";
  const isRightEdgePeek = position === "right-edge-peek";
  const isLargeDesktop = vw >= 1280;
  const isDesktop = vw >= 1024;

  const positionStyle = useMemo((): React.CSSProperties => {
    if (isSideTab) {
      return { top: "50%", right: "-28px", transform: "translateY(-50%)" };
    }
    if (isAboveCart) {
      return { right: "18px", bottom: "155px" };
    }
    if (isRightEdgePeek) {
      return { top: "56%", right: "-24px" };
    }
    if (position === "bottom-right" && isDesktop) {
      const inset = isLargeDesktop ? "32px" : "24px";
      return { bottom: inset, right: inset };
    }
    const styles: Record<string, React.CSSProperties> = {
      "bottom-right": { bottom: "1.5rem", right: "1.5rem" },
      "bottom-left": { bottom: "1.5rem", left: "1.5rem" },
      "top-right": { top: "1.5rem", right: "1.5rem" },
      "top-left": { top: "1.5rem", left: "1.5rem" },
    };
    return styles[position] || { bottom: "1.5rem", right: "1.5rem" };
  }, [position, isSideTab, isAboveCart, isRightEdgePeek, isDesktop, isLargeDesktop]);

  const fontStyle = widgetFont ? { fontFamily: `'${widgetFont}', sans-serif` } : {};

  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDragging) {
      if ("vibrate" in navigator) navigator.vibrate(10);
      onOpen();
    }
  }, [isDragging, onOpen]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(false);
  }, []);

  const handleMouseUp = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (dragStartRef.current) {
      const dx = Math.abs(e.clientX - dragStartRef.current.x);
      const dy = Math.abs(e.clientY - dragStartRef.current.y);
      if (dx > dragThreshold || dy > dragThreshold) {
        setIsDragging(true);
        return;
      }
    }
    setIsDragging(false);
  }, []);

  if (!visible) return null;

  const isDarkMinimal = widgetVariant === "dark-minimal";

  // Shared shape-critical inline styles for ALL round-bubble launchers.
  // These MUST be inline so the button is round on first paint, before the
  // deferred widget CSS bundle is injected on click.
  const roundBase: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "9999px",
    aspectRatio: "1 / 1",
    overflow: "hidden",
    border: "none",
    cursor: "pointer",
    color: "white",
    pointerEvents: "auto",
    transition: "transform 150ms ease",
    WebkitTapHighlightColor: "transparent",
  };

  const renderButton = () => {
    if (widgetVariant === "text-bar") {
      return (
        <button
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          style={{
            padding: "12px 20px",
            borderRadius: "16px",
            boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)",
            backgroundColor: primaryColor,
            color: "white",
            pointerEvents: "auto",
            border: "none",
            fontSize: "14px",
            fontWeight: 500,
            cursor: "pointer",
            transition: "transform 150ms ease",
            WebkitTapHighlightColor: "transparent",
            ...fontStyle,
          }}
          aria-label="Open chat widget"
        >
          Let me know if you need help
        </button>
      );
    }

    if (widgetVariant === "pill") {
      return (
        <button
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "10px 16px",
            borderRadius: "9999px",
            boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)",
            backgroundColor: primaryColor,
            color: "white",
            pointerEvents: "auto",
            border: "none",
            fontSize: "13px",
            fontWeight: 500,
            cursor: "pointer",
            transition: "transform 150ms ease",
            WebkitTapHighlightColor: "transparent",
            ...fontStyle,
          }}
          aria-label="Open chat widget"
        >
          {launcherEmoji ? (
            <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden>{launcherEmoji}</span>
          ) : (
            <MessageCircle style={{ width: 20, height: 20 }} />
          )}
          <span>Chat with us</span>
        </button>
      );
    }

    // Side tab right center — half-circle pinned to right edge
    if (isSideTab) {
      const size = 64;
      return (
        <button
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          style={{
            ...roundBase,
            width: size,
            height: size,
            minWidth: size,
            minHeight: size,
            paddingLeft: 10,
            backgroundColor: primaryColor,
            boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)",
            justifyContent: "flex-start",
          }}
          aria-label="Open chat widget"
        >
          {launcherEmoji ? (
            <span style={{ fontSize: 22, lineHeight: 1 }} aria-hidden>{launcherEmoji}</span>
          ) : (
            <ChevronLeft style={{ width: 22, height: 22 }} />
          )}
        </button>
      );
    }

    // Above-cart compact round bubble
    if (isAboveCart) {
      return (
        <button
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          style={{
            ...roundBase,
            width: 48,
            height: 48,
            minWidth: 48,
            minHeight: 48,
            maxWidth: 48,
            maxHeight: 48,
            backgroundColor: primaryColor,
            boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
          }}
          aria-label="Open chat widget"
        >
          {launcherEmoji ? (
            <span style={{ fontSize: 22, lineHeight: 1 }} aria-hidden>{launcherEmoji}</span>
          ) : (
            <MessageCircle style={{ width: 22, height: 22 }} />
          )}
        </button>
      );
    }

    // Right-edge half-visible peek bubble (mobile-only via resolver)
    if (isRightEdgePeek) {
      return (
        <button
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          style={{
            ...roundBase,
            width: 52,
            height: 52,
            minWidth: 52,
            minHeight: 52,
            maxWidth: 52,
            maxHeight: 52,
            backgroundColor: primaryColor,
            boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
            // Nudge icon toward the visible (left) half of the bubble
            paddingRight: 18,
          }}
          aria-label="Open chat widget"
        >
          {launcherEmoji ? (
            <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden>{launcherEmoji}</span>
          ) : (
            <MessageCircle style={{ width: 20, height: 20 }} />
          )}
        </button>
      );
    }

    // Default bubble (and dark-minimal): standard round launcher
    const Icon = MessageCircle;
    const bubbleSize = position === "bottom-right" && isLargeDesktop ? 64 : BUBBLE_SIZE;
    const iconSize = bubbleSize >= 64 ? 28 : 24;

    return (
      <button
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        style={{
          ...roundBase,
          width: bubbleSize,
          height: bubbleSize,
          minWidth: bubbleSize,
          minHeight: bubbleSize,
          maxWidth: bubbleSize,
          maxHeight: bubbleSize,
          backgroundColor: primaryColor,
          boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)",
        }}
        aria-label="Open chat widget"
      >
        {launcherEmoji ? (
          <span style={{ fontSize: iconSize + 4, lineHeight: 1 }} aria-hidden>{launcherEmoji}</span>
        ) : (
          <Icon style={{ width: iconSize, height: iconSize }} />
        )}
      </button>
    );
  };

  return (
    <div
      data-zh-wrap={theme === "atlas-dark" ? "launcher" : undefined}
      data-zh-pos={theme === "atlas-dark" ? position : undefined}
      style={{ position: "fixed", zIndex: 2147483647, pointerEvents: "none", ...positionStyle }}
    >
      <div data-zh={theme === "atlas-dark" ? "launcher" : undefined} style={{ pointerEvents: "auto" }}>{renderButton()}</div>
    </div>
  );
};
