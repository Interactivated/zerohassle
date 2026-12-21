import { Home, HelpCircle, MessageCircle } from "lucide-react";

export type WidgetTab = 'home' | 'help' | 'messages';

interface WidgetBottomNavProps {
  activeTab: WidgetTab;
  onTabChange: (tab: WidgetTab) => void;
  primaryColor: string;
  unreadMessages?: number;
  openTickets?: number;
}

export const WidgetBottomNav = ({
  activeTab,
  onTabChange,
  primaryColor,
  unreadMessages = 0,
  openTickets = 0,
}: WidgetBottomNavProps) => {
  const tabs = [
    { id: 'home' as WidgetTab, icon: Home, label: 'Home' },
    { id: 'help' as WidgetTab, icon: HelpCircle, label: 'Help', badge: openTickets },
    { id: 'messages' as WidgetTab, icon: MessageCircle, label: 'Messages', badge: unreadMessages },
  ];

  return (
    <div className="flex items-center justify-around border-t bg-white py-2 px-4">
      {tabs.map(tab => {
        const isActive = activeTab === tab.id;
        const Icon = tab.icon;
        
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className="flex flex-col items-center gap-0.5 py-1 px-3 relative transition-colors"
          >
            <div className="relative">
              <Icon 
                className="h-5 w-5 transition-colors"
                style={{ color: isActive ? primaryColor : '#9ca3af' }}
              />
              {(tab.badge ?? 0) > 0 && (
                <span 
                  className="absolute -top-1 -right-1.5 min-w-[16px] h-4 rounded-full text-[10px] font-bold flex items-center justify-center text-white px-1"
                  style={{ backgroundColor: primaryColor }}
                >
                  {(tab.badge ?? 0) > 99 ? '99+' : tab.badge}
                </span>
              )}
            </div>
            <span 
              className="text-[11px] font-medium transition-colors"
              style={{ color: isActive ? primaryColor : '#9ca3af' }}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
