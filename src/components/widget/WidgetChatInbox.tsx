import { useState, useRef } from "react";
import { MessageCircle, Plus, ChevronRight, Trash2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";

export interface Conversation {
  id: string;
  title?: string;
  lastMessage: string;
  lastMessageTime: string;
  agentName?: string;
  agentAvatar?: string;
  isHumanAgent?: boolean;
  isResolved: boolean;
  unreadCount: number;
}

interface WidgetChatInboxProps {
  conversations: Conversation[];
  primaryColor: string;
  onConversationClick: (conversationId: string) => void;
  onNewChat: () => void;
  onDeleteConversation?: (conversationId: string) => void;
}

export const WidgetChatInbox = ({
  conversations,
  primaryColor,
  onConversationClick,
  onNewChat,
  onDeleteConversation,
}: WidgetChatInboxProps) => {
  const activeConversations = conversations.filter(c => !c.isResolved);
  const resolvedConversations = conversations.filter(c => c.isResolved);

  const ConversationItem = ({ conversation }: { conversation: Conversation }) => {
    const [swipeX, setSwipeX] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [hasTriggeredHaptic, setHasTriggeredHaptic] = useState(false);
    const startXRef = useRef(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const containerWidth = 300; // Approximate width for swipe threshold
    const deleteThreshold = 150; // Swipe past this to auto-delete

    const triggerHapticFeedback = () => {
      if ('vibrate' in navigator) {
        navigator.vibrate(50); // Short 50ms vibration
      }
    };

    const triggerDelete = () => {
      if (isDeleting) return;
      setIsDeleting(true);
      // Animate out fully then delete
      setSwipeX(containerWidth);
      setTimeout(() => {
        onDeleteConversation?.(conversation.id);
      }, 200);
    };

    const handleTouchStart = (e: React.TouchEvent) => {
      if (isDeleting) return;
      startXRef.current = e.touches[0].clientX;
      setIsDragging(true);
    };

    const handleTouchMove = (e: React.TouchEvent) => {
      if (!isDragging || isDeleting) return;
      const currentX = e.touches[0].clientX;
      const diff = startXRef.current - currentX;
      // Allow swiping left up to full width
      const newSwipeX = Math.max(0, Math.min(diff, containerWidth));
      setSwipeX(newSwipeX);
      
      // Trigger haptic when crossing threshold
      if (newSwipeX >= deleteThreshold && !hasTriggeredHaptic) {
        triggerHapticFeedback();
        setHasTriggeredHaptic(true);
      } else if (newSwipeX < deleteThreshold && hasTriggeredHaptic) {
        setHasTriggeredHaptic(false);
      }
    };

    const handleTouchEnd = () => {
      if (isDeleting) return;
      setIsDragging(false);
      setHasTriggeredHaptic(false);
      if (swipeX >= deleteThreshold) {
        // Past threshold - delete immediately
        triggerDelete();
      } else {
        // Reset
        setSwipeX(0);
      }
    };

    const handleMouseDown = (e: React.MouseEvent) => {
      if (isDeleting) return;
      startXRef.current = e.clientX;
      setIsDragging(true);
    };

    const handleMouseMove = (e: React.MouseEvent) => {
      if (!isDragging || isDeleting) return;
      const diff = startXRef.current - e.clientX;
      const newSwipeX = Math.max(0, Math.min(diff, containerWidth));
      setSwipeX(newSwipeX);
    };

    const handleMouseUp = () => {
      if (isDeleting) return;
      setIsDragging(false);
      setHasTriggeredHaptic(false);
      if (swipeX >= deleteThreshold) {
        triggerDelete();
      } else {
        setSwipeX(0);
      }
    };

    const handleMouseLeave = () => {
      if (isDragging && !isDeleting) {
        setIsDragging(false);
        if (swipeX >= deleteThreshold) {
          triggerDelete();
        } else {
          setSwipeX(0);
        }
      }
    };

    const handleClick = () => {
      if (swipeX === 0 && !isDeleting) {
        onConversationClick(conversation.id);
      } else if (swipeX > 0 && !isDeleting) {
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

        {/* Main conversation item */}
        <div
          className="flex items-center gap-3 p-3 cursor-pointer transition-all border-b last:border-b-0"
          style={{ 
            borderColor: 'rgba(255,255,255,0.08)',
            backgroundColor: conversation.unreadCount > 0 ? 'rgba(255,255,255,0.08)' : '#1a1a2e',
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
          <Avatar className="h-10 w-10 flex-shrink-0">
            {conversation.agentAvatar ? (
              <AvatarImage src={conversation.agentAvatar} alt={conversation.agentName || 'Agent'} />
            ) : (
              <AvatarFallback 
                className="text-white text-sm font-semibold"
                style={{ 
                  backgroundColor: conversation.isHumanAgent ? primaryColor : '#6b7280' 
                }}
              >
                {conversation.isHumanAgent 
                  ? (conversation.agentName || 'A').charAt(0).toUpperCase()
                  : '🤖'
                }
              </AvatarFallback>
            )}
          </Avatar>
          
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-0.5">
              <span className="text-sm font-medium truncate" style={{ color: '#e5e7eb' }}>
                {conversation.title || conversation.agentName || (conversation.isHumanAgent ? 'Support Agent' : 'AI Assistant')}
              </span>
              <span className="text-xs flex-shrink-0 ml-2" style={{ color: '#9ca3af' }}>
                {formatDistanceToNow(new Date(conversation.lastMessageTime), { addSuffix: false })}
              </span>
            </div>
            <p className="text-sm truncate" style={{ color: '#9ca3af' }}>{conversation.lastMessage}</p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {conversation.unreadCount > 0 && (
              <span 
                className="min-w-[20px] h-5 rounded-full text-xs font-bold flex items-center justify-center text-white px-1.5"
                style={{ backgroundColor: primaryColor }}
              >
                {conversation.unreadCount > 9 ? '9+' : conversation.unreadCount}
              </span>
            )}
            
            <ChevronRight className="h-5 w-5" style={{ color: '#6b7280' }} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: 'transparent' }}>
      <ScrollArea className="flex-1">
        {/* Active conversations */}
        {activeConversations.length > 0 && (
          <div>
            {activeConversations.map(conversation => (
              <ConversationItem key={conversation.id} conversation={conversation} />
            ))}
          </div>
        )}

        {/* Resolved conversations */}
        {resolvedConversations.length > 0 && (
          <div>
            {activeConversations.length > 0 && (
              <div className="px-3 py-2 text-xs font-medium" style={{ backgroundColor: 'rgba(255,255,255,0.05)', color: '#9ca3af' }}>
                Completed
              </div>
            )}
            {resolvedConversations.map(conversation => (
              <div key={conversation.id} className="opacity-70">
                <ConversationItem conversation={conversation} />
              </div>
            ))}
          </div>
        )}

        {/* Empty state */}
        {conversations.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-4">
            <MessageCircle className="h-12 w-12 mb-4" style={{ color: '#6b7280' }} />
            <p className="text-sm text-center mb-4" style={{ color: '#9ca3af' }}>No conversations yet</p>
            <Button
              onClick={onNewChat}
              className="text-white"
              style={{ backgroundColor: primaryColor }}
            >
              <Plus className="h-4 w-4 mr-2" />
              Start a conversation
            </Button>
          </div>
        )}
      </ScrollArea>

      {/* New chat button - fixed at bottom if there are conversations */}
      {conversations.length > 0 && (
        <div className="p-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)', backgroundColor: 'rgba(255,255,255,0.03)' }}>
          <Button
            onClick={onNewChat}
            variant="outline"
            className="w-full gap-2"
            style={{ borderColor: primaryColor, color: primaryColor }}
          >
            <MessageCircle className="h-4 w-4" />
            Ask a question
          </Button>
        </div>
      )}
    </div>
  );
};
