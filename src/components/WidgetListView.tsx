import { useState } from "react";
import { PrefetchLink } from "@/components/ui/prefetch-link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Edit, Trash2, ChevronDown, ChevronRight, BarChart2 } from "lucide-react";
import { AccessibleWidget, getAccessTypeBadgeColor, getAccessTypeLabel } from "@/hooks/useWidgetAccess";
import { getPlanBadgeColor } from "./AdminWidgetFilters";
import { format } from "date-fns";

interface WidgetListViewProps {
  widgets: AccessibleWidget[];
  isAdmin: boolean;
  onDeleteWidget: (widgetId: string) => void;
  showUnusedSection?: boolean;
}

function isUnusedWidget(widget: AccessibleWidget): boolean {
  // Check if domain is a placeholder (matches the pattern my-site-{uuid}-{timestamp}.com)
  return /^my-site-[a-f0-9]+-\d+\.com$/i.test(widget.domain);
}

export function WidgetListView({ widgets, isAdmin, onDeleteWidget, showUnusedSection = false }: WidgetListViewProps) {
  const [isUnusedOpen, setIsUnusedOpen] = useState(false);
  const activeWidgets = showUnusedSection ? widgets.filter(w => !isUnusedWidget(w)) : widgets;
  const unusedWidgets = showUnusedSection ? widgets.filter(w => isUnusedWidget(w)) : [];

  const renderTable = (widgetList: AccessibleWidget[], title?: string, isCollapsed?: boolean) => (
    <div className="space-y-2">
      {title && !isCollapsed && (
        <h3 className="text-sm font-medium text-muted-foreground px-1">{title}</h3>
      )}
      <div className={`rounded-md border overflow-hidden ${isCollapsed ? 'opacity-60' : ''}`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[250px]">Widget</TableHead>
              <TableHead>Domain</TableHead>
              {isAdmin && <TableHead>Owner</TableHead>}
              {isAdmin && <TableHead>Plan</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {widgetList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={isAdmin ? 7 : 5} className="text-center py-8 text-muted-foreground">
                  No widgets found
                </TableCell>
              </TableRow>
            ) : (
              widgetList.map((widget) => (
                <TableRow key={widget.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <span className="truncate max-w-[200px]">
                        {widget.widget_title || widget.domain}
                      </span>
                      {!isAdmin && (
                        <Badge className={getAccessTypeBadgeColor(widget.accessType)} variant="secondary">
                          {getAccessTypeLabel(widget.accessType)}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="text-sm text-muted-foreground truncate max-w-[200px] block">
                      {widget.domain}
                    </span>
                  </TableCell>
                  {isAdmin && (
                    <TableCell>
                      <span className="text-sm truncate max-w-[180px] block">
                        {widget.owner_email || "—"}
                      </span>
                    </TableCell>
                  )}
                  {isAdmin && (
                    <TableCell>
                      {widget.owner_plan ? (
                        <Badge className={getPlanBadgeColor(widget.owner_plan)} variant="secondary">
                          {widget.owner_plan}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    <Badge variant={widget.enabled ? "default" : "secondary"} className={widget.enabled ? "bg-green-500/20 text-green-700 dark:text-green-400 hover:bg-green-500/30" : ""}>
                      {widget.enabled ? "Active" : "Disabled"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <span className="text-sm text-muted-foreground">
                      {widget.created_at ? format(new Date(widget.created_at), 'MMM d, yyyy') : "—"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <PrefetchLink to={`/analytics/${widget.id}`}>
                        <Button variant="ghost" size="sm" title="Analytics">
                          <BarChart2 className="h-4 w-4" />
                        </Button>
                      </PrefetchLink>
                      <PrefetchLink to={`/widget-config/${widget.id}`}>
                        <Button variant="ghost" size="sm" title="Edit">
                          <Edit className="h-4 w-4" />
                        </Button>
                      </PrefetchLink>
                      {widget.accessType === "owner" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onDeleteWidget(widget.id)}
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {showUnusedSection && unusedWidgets.length > 0 ? (
        <>
          {renderTable(activeWidgets, `Active Widgets (${activeWidgets.length})`)}
          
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
              {renderTable(unusedWidgets, undefined, true)}
            </CollapsibleContent>
          </Collapsible>
        </>
      ) : (
        renderTable(widgets)
      )}
    </div>
  );
}
