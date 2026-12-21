import { ReactNode, useEffect, useRef, useState, memo } from "react";
import { cn } from "@/lib/utils";

interface AnimatedSectionProps {
  children: ReactNode;
  className?: string;
  animation?: "fade-in-up" | "slide-in-left" | "slide-in-right" | "scale-in";
  delay?: number;
}

export const AnimatedSection = memo(({ 
  children, 
  className, 
  animation = "fade-in-up",
  delay = 0
}: AnimatedSectionProps) => {
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const currentRef = ref.current;
    if (!currentRef) return;

    // Use requestIdleCallback to avoid forced reflow during critical path
    const scheduleVisibility = () => {
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(() => {
          setTimeout(() => setIsVisible(true), delay);
        }, { timeout: 100 });
      } else {
        setTimeout(() => setIsVisible(true), delay);
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          scheduleVisibility();
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '50px' }
    );

    observer.observe(currentRef);

    return () => observer.disconnect();
  }, [delay]);

  return (
    <div
      ref={ref}
      className={cn(
        "transition-opacity duration-700",
        isVisible ? "opacity-100" : "opacity-0",
        className
      )}
      style={{ 
        contain: 'paint'
      }}
    >
      {children}
    </div>
  );
});

AnimatedSection.displayName = 'AnimatedSection';
