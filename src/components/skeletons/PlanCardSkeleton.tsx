import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface PlanCardSkeletonProps {
  /** Number of feature lines to show (default: 4) */
  featureCount?: number;
  /** Whether to show the billing toggle options (default: true) */
  showBillingToggle?: boolean;
  /** Whether this is the "Free" plan style with simpler layout (default: false) */
  isSimple?: boolean;
}

export function PlanCardSkeleton({ 
  featureCount = 4, 
  showBillingToggle = true,
  isSimple = false 
}: PlanCardSkeletonProps) {
  if (isSimple) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-12" />
          </div>
          <Skeleton className="h-8 w-16 mt-2" />
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {Array.from({ length: featureCount }).map((_, i) => (
              <div key={i} className="flex items-center gap-2">
                <Skeleton className="h-4 w-4 rounded" />
                <Skeleton className="h-4 w-full max-w-[140px]" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <Skeleton className="h-6 w-16" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {showBillingToggle && (
          <div className="grid grid-cols-2 gap-2">
            <div className="p-3 border rounded-lg">
              <Skeleton className="h-7 w-16 mb-1" />
              <Skeleton className="h-3 w-14" />
            </div>
            <div className="p-3 border rounded-lg">
              <Skeleton className="h-7 w-16 mb-1" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-12 mt-1" />
            </div>
          </div>
        )}
        <div className="space-y-2">
          {Array.from({ length: featureCount }).map((_, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-4 w-full max-w-[180px]" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

interface PlanCardsGridSkeletonProps {
  /** Number of plan cards to show (default: 3) */
  cardCount?: number;
  /** Number of feature lines per card (default: 4) */
  featureCount?: number;
}

export function PlanCardsGridSkeleton({ 
  cardCount = 3, 
  featureCount = 4 
}: PlanCardsGridSkeletonProps) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {Array.from({ length: cardCount }).map((_, i) => (
        <PlanCardSkeleton 
          key={i} 
          featureCount={featureCount}
          isSimple={i === 0} // First card is usually the simple "Free" plan
        />
      ))}
    </div>
  );
}
