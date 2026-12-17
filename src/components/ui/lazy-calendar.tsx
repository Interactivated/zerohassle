import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";

// Lazy load the Calendar component (~50KB savings from react-day-picker)
const CalendarImpl = React.lazy(() => 
  import("@/components/ui/calendar").then(module => ({ default: module.Calendar }))
);

export type CalendarProps = React.ComponentProps<typeof CalendarImpl>;

const CalendarSkeleton = () => (
  <div className="p-3 space-y-4">
    <div className="flex justify-between items-center">
      <Skeleton className="h-7 w-7" />
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-7" />
    </div>
    <div className="grid grid-cols-7 gap-1">
      {[...Array(7)].map((_, i) => (
        <Skeleton key={`header-${i}`} className="h-4 w-9" />
      ))}
      {[...Array(35)].map((_, i) => (
        <Skeleton key={`day-${i}`} className="h-9 w-9" />
      ))}
    </div>
  </div>
);

export function LazyCalendar(props: CalendarProps) {
  return (
    <React.Suspense fallback={<CalendarSkeleton />}>
      <CalendarImpl {...props} />
    </React.Suspense>
  );
}

LazyCalendar.displayName = "LazyCalendar";
