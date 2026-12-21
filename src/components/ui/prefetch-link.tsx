import { forwardRef, useCallback } from "react";
import { Link, LinkProps } from "react-router-dom";
import { prefetchRoute } from "@/hooks/usePrefetch";

export interface PrefetchLinkProps extends Omit<LinkProps, "prefetch"> {
  /**
   * Whether to prefetch on hover (default: true)
   */
  prefetch?: boolean;
}

/**
 * A Link component that prefetches the route's lazy component on hover/focus.
 * This improves perceived performance by loading the component before navigation.
 */
export const PrefetchLink = forwardRef<HTMLAnchorElement, PrefetchLinkProps>(
  ({ prefetch = true, to, onMouseEnter, onFocus, onTouchStart, ...props }, ref) => {
    const path = typeof to === "string" ? to : to.pathname || "";

    const handlePrefetch = useCallback(() => {
      if (prefetch && path) {
        prefetchRoute(path);
      }
    }, [prefetch, path]);

    const handleMouseEnter = useCallback(
      (e: React.MouseEvent<HTMLAnchorElement>) => {
        handlePrefetch();
        onMouseEnter?.(e);
      },
      [handlePrefetch, onMouseEnter]
    );

    const handleFocus = useCallback(
      (e: React.FocusEvent<HTMLAnchorElement>) => {
        handlePrefetch();
        onFocus?.(e);
      },
      [handlePrefetch, onFocus]
    );

    const handleTouchStart = useCallback(
      (e: React.TouchEvent<HTMLAnchorElement>) => {
        handlePrefetch();
        onTouchStart?.(e);
      },
      [handlePrefetch, onTouchStart]
    );

    return (
      <Link
        ref={ref}
        to={to}
        onMouseEnter={handleMouseEnter}
        onFocus={handleFocus}
        onTouchStart={handleTouchStart}
        {...props}
      />
    );
  }
);

PrefetchLink.displayName = "PrefetchLink";
