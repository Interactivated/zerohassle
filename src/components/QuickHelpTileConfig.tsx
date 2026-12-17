import { useState } from "react";
import { GripVertical, MessageCircle, Ticket, History, Clock, DollarSign, HelpCircle, Search, Pencil } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export interface QuickHelpTileConfig {
  id: string;
  label: string;
  prompt: string;
  enabled: boolean;
  order: number;
}

interface QuickHelpTileConfigProps {
  tiles: QuickHelpTileConfig[];
  onChange: (tiles: QuickHelpTileConfig[]) => void;
}

const TILE_ICONS: Record<string, React.ReactNode> = {
  "ai-assistant": <MessageCircle className="h-4 w-4" />,
  "create-ticket": <Ticket className="h-4 w-4" />,
  "fetch-history": <History className="h-4 w-4" />,
  "support-hours": <Clock className="h-4 w-4" />,
  "pricing": <DollarSign className="h-4 w-4" />,
  "troubleshooting": <HelpCircle className="h-4 w-4" />,
  "product-search": <Search className="h-4 w-4" />,
};

export const QuickHelpTileConfigComponent = ({ tiles, onChange }: QuickHelpTileConfigProps) => {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [editingTile, setEditingTile] = useState<QuickHelpTileConfig | null>(null);

  const sortedTiles = [...tiles].sort((a, b) => a.order - b.order);

  const handleToggle = (id: string, enabled: boolean) => {
    const updated = tiles.map(tile => 
      tile.id === id ? { ...tile, enabled } : tile
    );
    onChange(updated);
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newTiles = [...sortedTiles];
    const draggedTile = newTiles[draggedIndex];
    newTiles.splice(draggedIndex, 1);
    newTiles.splice(index, 0, draggedTile);

    // Update order values
    const reordered = newTiles.map((tile, i) => ({ ...tile, order: i }));
    onChange(reordered);
    setDraggedIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const handleSaveEdit = (updatedTile: QuickHelpTileConfig) => {
    const updated = tiles.map(tile => 
      tile.id === updatedTile.id ? updatedTile : tile
    );
    onChange(updated);
    setEditingTile(null);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Drag to reorder, toggle to enable/disable, or click edit to customize labels and prompts.
      </p>
      
      {sortedTiles.map((tile, index) => (
        <Card
          key={tile.id}
          className={`p-3 flex items-center gap-3 ${
            draggedIndex === index ? "opacity-50 border-primary" : ""
          } ${!tile.enabled ? "opacity-60" : ""}`}
          draggable
          onDragStart={() => handleDragStart(index)}
          onDragOver={(e) => handleDragOver(e, index)}
          onDragEnd={handleDragEnd}
        >
          <div className="cursor-grab hover:text-primary">
            <GripVertical className="h-5 w-5 text-muted-foreground" />
          </div>
          
          <div className="flex items-center justify-center h-8 w-8 rounded-md bg-muted">
            {TILE_ICONS[tile.id] || <HelpCircle className="h-4 w-4" />}
          </div>
          
          <div className="flex-1 min-w-0">
            <p className="font-medium text-sm truncate">{tile.label}</p>
            <p className="text-xs text-muted-foreground truncate">{tile.prompt}</p>
          </div>
          
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="sm" onClick={() => setEditingTile(tile)}>
                <Pencil className="h-4 w-4" />
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit Quick Help Tile</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="tile-label">Label</Label>
                  <Input
                    id="tile-label"
                    defaultValue={tile.label}
                    onChange={(e) => {
                      if (editingTile) {
                        setEditingTile({ ...editingTile, label: e.target.value });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (editingTile) {
                        setEditingTile({ ...editingTile, label: (e.target as HTMLInputElement).value });
                      }
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    The text shown on the tile button
                  </p>
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="tile-prompt">Prompt</Label>
                  <Textarea
                    id="tile-prompt"
                    defaultValue={tile.prompt}
                    onChange={(e) => {
                      if (editingTile) {
                        setEditingTile({ ...editingTile, prompt: e.target.value });
                      }
                    }}
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    The message sent when the tile is clicked
                  </p>
                </div>
                
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setEditingTile(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => editingTile && handleSaveEdit(editingTile)}
                  >
                    Save Changes
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
          
          <Switch
            checked={tile.enabled}
            onCheckedChange={(checked) => handleToggle(tile.id, checked)}
          />
        </Card>
      ))}
    </div>
  );
};

export const DEFAULT_QUICK_HELP_TILES: QuickHelpTileConfig[] = [
  {
    id: "ai-assistant",
    label: "Talk with AI assistant",
    prompt: "Hello! I would like to chat with the AI assistant.",
    enabled: true,
    order: 0,
  },
  {
    id: "create-ticket",
    label: "Create a ticket",
    prompt: "I would like to create a support ticket for my issue.",
    enabled: true,
    order: 1,
  },
  {
    id: "fetch-history",
    label: "Fetch my tickets & chat history",
    prompt: "Can you help me find my previous tickets and chat history?",
    enabled: true,
    order: 2,
  },
  {
    id: "support-hours",
    label: "Human support working hours",
    prompt: "What are the human support working hours? I would like to know when agents are available.",
    enabled: true,
    order: 3,
  },
  {
    id: "pricing",
    label: "Pricing",
    prompt: "Can you tell me about the pricing options?",
    enabled: true,
    order: 4,
  },
  {
    id: "troubleshooting",
    label: "Troubleshooting help",
    prompt: "I need help troubleshooting an issue.",
    enabled: true,
    order: 5,
  },
  {
    id: "product-search",
    label: "Product search",
    prompt: "I am looking for a specific product. Can you help me search?",
    enabled: true,
    order: 6,
  },
];