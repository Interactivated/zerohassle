import { MessageCircle, Ticket, History, Clock, DollarSign, HelpCircle, Search } from "lucide-react";
import { Card } from "@/components/ui/card";

export interface QuickHelpTileConfig {
  id: string;
  label: string;
  prompt: string;
  enabled: boolean;
  order: number;
}

interface WidgetQuickHelpProps {
  primaryColor: string;
  onTileClick: (prompt: string) => void;
  supportHours?: string;
  tiles?: QuickHelpTileConfig[];
  isDarkMinimal?: boolean;
}

const TILE_ICONS: Record<string, React.ReactNode> = {
  "ai-assistant": <MessageCircle className="h-5 w-5" />,
  "create-ticket": <Ticket className="h-5 w-5" />,
  "fetch-history": <History className="h-5 w-5" />,
  "support-hours": <Clock className="h-5 w-5" />,
  "pricing": <DollarSign className="h-5 w-5" />,
  "troubleshooting": <HelpCircle className="h-5 w-5" />,
  "product-search": <Search className="h-5 w-5" />,
};

const DEFAULT_TILES: QuickHelpTileConfig[] = [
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

export const WidgetQuickHelp = ({
  primaryColor,
  onTileClick,
  supportHours,
  tiles,
  isDarkMinimal = false,
}: WidgetQuickHelpProps) => {
  // If tiles prop is explicitly provided (even as empty array) use it; otherwise fall back to defaults
  const tilesToUse = tiles !== undefined ? tiles : DEFAULT_TILES;
  const activeTiles = tilesToUse
    .filter(tile => tile.enabled)
    .sort((a, b) => a.order - b.order);

  // Nothing to show — render nothing (hides the "Quick help" heading too)
  if (activeTiles.length === 0) return null;

  // Dark-minimal: full-width pill buttons stacked vertically
  if (isDarkMinimal) {
    return (
      <div className="flex flex-col gap-2" style={{ color: '#ffffff' }}>
        {activeTiles.map((tile) => (
          <button
            key={tile.id}
            onClick={() => onTileClick(tile.prompt)}
            className="w-full text-center transition-all hover:scale-[1.01]"
            style={{
              padding: '0.625rem 1rem',
              borderRadius: '1.5rem',
              fontSize: '0.8125rem',
              fontWeight: 500,
              backgroundColor: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.12)',
              color: 'rgba(255,255,255,0.9)',
              cursor: 'pointer',
            }}
          >
            {tile.label}
          </button>
        ))}
      </div>
    );
  }

  // Default: 2-column grid with icon tiles
  return (
    <div className="space-y-2" style={{ color: '#111827' }}>
      <p style={{ fontSize: '0.75rem', fontWeight: 500, paddingLeft: '0.25rem', marginBottom: '0.75rem', color: '#6b7280' }}>Quick help</p>
      <div className="grid grid-cols-2 gap-2">
        {activeTiles.map((tile) => (
          <Card
            key={tile.id}
            className="p-3 cursor-pointer hover:shadow-md transition-all hover:scale-[1.02]"
            style={{
              backgroundColor: '#ffffff',
              borderColor: '#f3f4f6',
              borderWidth: '1px',
            }}
            onClick={() => onTileClick(tile.prompt)}
          >
            <div className="flex flex-col items-center text-center gap-2">
              <div
                className="h-10 w-10 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: `${primaryColor}15` }}
              >
                <span style={{ color: primaryColor }}>
                  {TILE_ICONS[tile.id] || <HelpCircle className="h-5 w-5" />}
                </span>
              </div>
              <span style={{ fontSize: '0.75rem', fontWeight: 500, lineHeight: '1.25', color: '#374151' }}>
                {tile.label}
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
