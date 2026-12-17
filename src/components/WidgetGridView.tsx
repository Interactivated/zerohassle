import { useState } from "react";
import { PrefetchLink } from "@/components/ui/prefetch-link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Edit, Trash2, ChevronDown, ChevronRight, BarChart2 } from "lucide-react";
import { AccessibleWidget, getAccessTypeBadgeColor, getAccessTypeLabel } from "@/hooks/useWidgetAccess";
import { getPlanBadgeColor } from "./AdminWidgetFilters";
import { format } from "date-fns";

interface WidgetGridViewProps {
  widgets: AccessibleWidget[];
  isAdmin: boolean;
  onDeleteWidget: (widgetId: string) => void;
  showUnusedSection?: boolean;
}

function isUnusedWidget(widget: AccessibleWidget): boolean {
  // Check if domain is a placeholder (matches the pattern my-site-{uuid}-{timestamp}.com)
  return /^my-site-[a-f0-9]+-\d+\.com$/i.test(widget.domain);
}

function WidgetCard({ widget, isAdmin, onDeleteWidget }: { widget: AccessibleWidget; isAdmin: boolean; onDeleteWidget: (id: string) => void }) {
  return (
    <Card className="hover:shadow-lg transition-shadow">
      <CardHeader>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <CardTitle className="text-lg truncate">
                {widget.widget_title || widget.domain}
              </CardTitle>
              {!isAdmin && (
                <Badge className={getAccessTypeBadgeColor(widget.accessType)}>
                  {getAccessTypeLabel(widget.accessType)}
                </Badge>
              )}
            </div>
            <CardDescription className="truncate">
              {widget.domain}
            </CardDescription>
            {isAdmin && (
              <div className="mt-2 space-y-1">
                {widget.owner_email && (
                  <p className="text-xs text-muted-foreground truncate">
                    Owner: {widget.owner_email}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  {widget.owner_plan && (
                    <Badge className={getPlanBadgeColor(widget.owner_plan)} variant="secondary">
                      {widget.owner_plan}
                    </Badge>
                  )}
                  {widget.created_at && (
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(widget.created_at), 'MMM d, yyyy')}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between">
          <span className={`text-xs px-2 py-1 rounded ${widget.enabled ? 'bg-green-500/20 text-green-700 dark:text-green-400' : 'bg-gray-500/20 text-gray-700 dark:text-gray-400'}`}>
            {widget.enabled ? 'Active' : 'Disabled'}
          </span>
          <div className="flex gap-1">
            <PrefetchLink to={`/analytics/${widget.id}`}>
              <Button variant="ghost" size="sm" className="gap-1">
                <BarChart2 className="w-4 h-4" />
                Analytics
              </Button>
            </PrefetchLink>
            <PrefetchLink to={`/widget-config/${widget.id}`}>
              <Button variant="ghost" size="sm" className="gap-1">
                <Edit className="w-4 h-4" />
                Edit
              </Button>
            </PrefetchLink>
            {widget.accessType === "owner" && (
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={() => onDeleteWidget(widget.id)}
                className="gap-2 text-destructive hover:text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function WidgetGridView({ widgets, isAdmin, onDeleteWidget, showUnusedSection = false }: WidgetGridViewProps) {
  const [isUnusedOpen, setIsUnusedOpen] = useState(false);
  const activeWidgets = showUnusedSection ? widgets.filter(w => !isUnusedWidget(w)) : widgets;
  const unusedWidgets = showUnusedSection ? widgets.filter(w => isUnusedWidget(w)) : [];

  return (
    <div className="space-y-8">
      {showUnusedSection && unusedWidgets.length > 0 ? (
        <>
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-muted-foreground">
              Active Widgets ({activeWidgets.length})
            </h3>
            {activeWidgets.length === 0 ? (
              <p className="text-muted-foreground text-sm py-4">No active widgets found</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeWidgets.map((widget) => (
                  <WidgetCard key={widget.id} widget={widget} isAdmin={isAdmin} onDeleteWidget={onDeleteWidget} />
                ))}
              </div>
            )}
          </div>
          
          <Collapsible open={isUnusedOpen} onOpenChange={setIsUnusedOpen}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="w-full justify-between px-1 py-2 h-auto hover:bg-muted/50">
                <span className="text-sm font-medium text-muted-foreground">
                  Unconfigured Widgets - No Site Set ({unusedWidgets.length})
                </span>
                {isUnusedOpen ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                )}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-3">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 opacity-60">
                {unusedWidgets.map((widget) => (
                  <WidgetCard key={widget.id} widget={widget} isAdmin={isAdmin} onDeleteWidget={onDeleteWidget} />
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {widgets.map((widget) => (
            <WidgetCard key={widget.id} widget={widget} isAdmin={isAdmin} onDeleteWidget={onDeleteWidget} />
          ))}
        </div>
      )}
    </div>
  );
}
