import { MessageCircle, HelpCircle, Search, ChevronRight, Download, Play } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card } from "@/components/ui/card";
import { formatDistanceToNow } from "date-fns";

interface Agent {
  id: string;
  name: string;
  avatar_url?: string;
}

interface RecentMessage {
  conversationId: string;
  agentName?: string;
  agentAvatar?: string;
  content: string;
  timestamp: string;
  isResolved: boolean;
}

interface Ticket {
  id: string;
  ticketNumber: string;
  subject: string;
  status: string;
  updatedAt: string;
}

interface KnowledgeArticle {
  id: string;
  title: string;
  category?: string;
  hasVideo?: boolean;
}

interface WidgetHomeProps {
  userName?: string;
  primaryColor: string;
  agents: Agent[];
  recentMessages: RecentMessage[];
  recentTickets: Ticket[];
  popularArticles: KnowledgeArticle[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSearchSubmit: () => void;
  onConversationClick: (conversationId: string) => void;
  onTicketClick: (ticketId: string) => void;
  onArticleClick: (articleId: string) => void;
  onStartNewChat: () => void;
}

export const WidgetHome = ({
  userName,
  primaryColor,
  agents,
  recentMessages,
  recentTickets,
  popularArticles,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onConversationClick,
  onTicketClick,
  onArticleClick,
  onStartNewChat,
}: WidgetHomeProps) => {
  const displayName = userName || "there";
  const unreadMessages = recentMessages.filter(m => !m.isResolved);
  const latestMessage = recentMessages[0];

  return (
    <div className="flex flex-col h-full">
      {/* Header with gradient background */}
      <div 
        className="px-4 pt-6 pb-8 text-white"
        style={{ 
          background: `linear-gradient(135deg, ${primaryColor} 0%, ${primaryColor}dd 100%)` 
        }}
      >
        {/* Agent avatars */}
        {agents.length > 0 && (
          <div className="flex -space-x-2 mb-4">
            {agents.slice(0, 4).map((agent, index) => (
              <Avatar 
                key={agent.id} 
                className="h-10 w-10 border-2 border-white ring-0"
                style={{ zIndex: 10 - index }}
              >
                {agent.avatar_url ? (
                  <AvatarImage src={agent.avatar_url} alt={agent.name} />
                ) : (
                  <AvatarFallback 
                    className="text-white text-sm font-semibold"
                    style={{ backgroundColor: `${primaryColor}88` }}
                  >
                    {agent.name.charAt(0).toUpperCase()}
                  </AvatarFallback>
                )}
              </Avatar>
            ))}
            {agents.length > 4 && (
              <Avatar className="h-10 w-10 border-2 border-white">
                <AvatarFallback className="bg-white/20 text-white text-xs font-semibold">
                  +{agents.length - 4}
                </AvatarFallback>
              </Avatar>
            )}
          </div>
        )}

        {/* Greeting */}
        <h2 className="text-xl font-semibold mb-1">
          Hi {displayName} 👋
        </h2>
        <p className="text-white/90 text-sm">How can we help?</p>
      </div>

      <ScrollArea className="flex-1 bg-gray-50">
        <div className="p-4 space-y-4">
          {/* Recent Message Card */}
          {latestMessage && (
            <Card 
              className="p-3 cursor-pointer hover:shadow-md transition-shadow bg-white"
              onClick={() => onConversationClick(latestMessage.conversationId)}
            >
              <div className="text-xs font-medium text-gray-500 mb-2">Recent message</div>
              <div className="flex items-center gap-3">
                <Avatar className="h-9 w-9">
                  {latestMessage.agentAvatar ? (
                    <AvatarImage src={latestMessage.agentAvatar} />
                  ) : (
                    <AvatarFallback style={{ backgroundColor: primaryColor }} className="text-white text-sm">
                      {(latestMessage.agentName || 'A').charAt(0)}
                    </AvatarFallback>
                  )}
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-900 truncate">{latestMessage.content}</p>
                  <p className="text-xs text-gray-500">
                    {latestMessage.agentName} • {formatDistanceToNow(new Date(latestMessage.timestamp), { addSuffix: false })}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 text-gray-400 flex-shrink-0" />
              </div>
            </Card>
          )}

          {/* Search Bar */}
          <Card className="p-2 bg-white">
            <div className="relative">
              <Input
                placeholder="Search for help"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && onSearchSubmit()}
                className="pr-10 border-0 bg-gray-50 focus-visible:ring-1"
                style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
              />
              <Search 
                className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 cursor-pointer"
                onClick={onSearchSubmit}
              />
            </div>
          </Card>

          {/* Popular Articles */}
          {popularArticles.length > 0 && (
            <Card className="bg-white overflow-hidden">
              {popularArticles.slice(0, 4).map((article, index) => (
                <div
                  key={article.id}
                  className={`flex items-center justify-between p-3 cursor-pointer hover:bg-gray-50 transition-colors ${
                    index !== popularArticles.length - 1 && index !== 3 ? 'border-b border-gray-100' : ''
                  }`}
                  onClick={() => onArticleClick(article.id)}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    {article.hasVideo && (
                      <Play className="h-4 w-4 text-gray-400 flex-shrink-0" />
                    )}
                    <span className="text-sm text-gray-700 truncate">{article.title}</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />
                </div>
              ))}
            </Card>
          )}

          {/* Ask a Question Card */}
          <Card 
            className="p-4 cursor-pointer hover:shadow-md transition-shadow bg-white"
            onClick={onStartNewChat}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-gray-900 mb-0.5">Ask a question</div>
                <div className="text-xs text-gray-500">AI Agent and team can help</div>
              </div>
              <div 
                className="h-10 w-10 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: `${primaryColor}15` }}
              >
                <MessageCircle className="h-5 w-5" style={{ color: primaryColor }} />
              </div>
            </div>
          </Card>

          {/* Recent Tickets Preview */}
          {recentTickets.length > 0 && (
            <div>
              <div className="text-xs font-medium text-gray-500 mb-2 px-1">Recent tickets</div>
              <Card className="bg-white overflow-hidden">
                {recentTickets.slice(0, 2).map((ticket, index) => (
                  <div
                    key={ticket.id}
                    className={`flex items-center justify-between p-3 cursor-pointer hover:bg-gray-50 transition-colors ${
                      index !== recentTickets.length - 1 && index !== 1 ? 'border-b border-gray-100' : ''
                    }`}
                    onClick={() => onTicketClick(ticket.id)}
                  >
                    <div className="flex-1 min-w-0">
                      <span className="text-xs font-mono text-gray-500">{ticket.ticketNumber}</span>
                      <p className="text-sm text-gray-700 truncate">{ticket.subject}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />
                  </div>
                ))}
              </Card>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
};
