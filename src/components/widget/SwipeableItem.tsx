import { useState, useRef, ReactNode } from "react";
import { Trash2 } from "lucide-react";

interface SwipeableItemProps {
  children: ReactNode;
  onDelete: () => void;
  deleteThreshold?: number;
  disabled?: boolean;
}

export const SwipeableItem = ({
  children,
  onDelete,
  deleteThreshold = 150,
  disabled = false,
}: SwipeableItemProps) => {
  const [swipeX, setSwipeX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [hasTriggeredHaptic, setHasTriggeredHaptic] = useState(false);
  const startXRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const containerWidth = 300;

  const triggerHapticFeedback = () => {
    if ('vibrate' in navigator) {
      navigator.vibrate(50);
    }
  };

  const triggerDelete = () => {
    if (isDeleting || disabled) return;
    setIsDeleting(true);
    setSwipeX(containerWidth);
    setTimeout(() => {
      onDelete();
    }, 200);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isDeleting || disabled) return;
    startXRef.current = e.touches[0].clientX;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || isDeleting || disabled) return;
    const currentX = e.touches[0].clientX;
    const diff = startXRef.current - currentX;
    const newSwipeX = Math.max(0, Math.min(diff, containerWidth));
    setSwipeX(newSwipeX);
    
    if (newSwipeX >= deleteThreshold && !hasTriggeredHaptic) {
      triggerHapticFeedback();
      setHasTriggeredHaptic(true);
    } else if (newSwipeX < deleteThreshold && hasTriggeredHaptic) {
      setHasTriggeredHaptic(false);
    }
  };

  const handleTouchEnd = () => {
    if (isDeleting || disabled) return;
    setIsDragging(false);
    setHasTriggeredHaptic(false);
    if (swipeX >= deleteThreshold) {
      triggerDelete();
    } else {
      setSwipeX(0);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (isDeleting || disabled) return;
    startXRef.current = e.clientX;
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || isDeleting || disabled) return;
    const diff = startXRef.current - e.clientX;
    const newSwipeX = Math.max(0, Math.min(diff, containerWidth));
    setSwipeX(newSwipeX);
  };

  const handleMouseUp = () => {
    if (isDeleting || disabled) return;
    setIsDragging(false);
    setHasTriggeredHaptic(false);
    if (swipeX >= deleteThreshold) {
      triggerDelete();
    } else {
      setSwipeX(0);
    }
  };

  const handleMouseLeave = () => {
    if (isDragging && !isDeleting && !disabled) {
      setIsDragging(false);
      if (swipeX >= deleteThreshold) {
        triggerDelete();
      } else {
        setSwipeX(0);
      }
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    if (swipeX > 0 && !isDeleting) {
      e.stopPropagation();
      setSwipeX(0);
    }
  };

  return (
    <div 
      ref={containerRef}
      className={`relative overflow-hidden transition-opacity ${isDeleting ? 'opacity-0' : ''}`}
      onMouseLeave={handleMouseLeave}
      style={{ transition: isDeleting ? 'opacity 0.2s ease-out' : undefined }}
    >
      {/* Delete indicator background */}
      <div 
        className="absolute right-0 top-0 bottom-0 flex items-center justify-end bg-red-500 text-white pr-4"
        style={{ width: '100%' }}
      >
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5" />
          <span className="text-sm font-medium">
            {swipeX >= deleteThreshold ? 'Release to delete' : 'Swipe to delete'}
          </span>
        </div>
      </div>

      {/* Main content */}
      <div
        className="relative bg-white"
        style={{ 
          transform: `translateX(-${swipeX}px)`,
          transition: isDragging ? 'none' : 'transform 0.2s ease-out'
        }}
        onClick={handleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        {children}
      </div>
    </div>
  );
};
