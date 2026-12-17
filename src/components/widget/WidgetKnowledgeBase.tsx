import { useState } from "react";
import { Search, ArrowLeft, Play, FileText, ChevronRight, ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export interface KnowledgeArticle {
  id: string;
  title: string;
  description?: string;
  content: string;
  category?: string;
  tags?: string[];
  videoUrl?: string;
  videoThumbnail?: string;
  hasVideo: boolean;
  sourceUrl?: string;
  updatedAt: string;
}

interface WidgetKnowledgeBaseProps {
  articles: KnowledgeArticle[];
  primaryColor: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  selectedArticle: KnowledgeArticle | null;
  onArticleSelect: (article: KnowledgeArticle | null) => void;
  onExpand?: () => void;
  isExpanded?: boolean;
}

export const WidgetKnowledgeBase = ({
  articles,
  primaryColor,
  searchQuery,
  onSearchChange,
  selectedArticle,
  onArticleSelect,
  onExpand,
  isExpanded,
}: WidgetKnowledgeBaseProps) => {
  const [playingVideo, setPlayingVideo] = useState(false);

  // Filter articles by search query
  const filteredArticles = articles.filter(article => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.toLowerCase();
    return (
      article.title.toLowerCase().includes(query) ||
      article.description?.toLowerCase().includes(query) ||
      article.content.toLowerCase().includes(query) ||
      article.category?.toLowerCase().includes(query) ||
      article.tags?.some(tag => tag.toLowerCase().includes(query))
    );
  });

  // Group articles by category
  const groupedArticles = filteredArticles.reduce((acc, article) => {
    const category = article.category || 'General';
    if (!acc[category]) acc[category] = [];
    acc[category].push(article);
    return acc;
  }, {} as Record<string, KnowledgeArticle[]>);

  // Article detail view
  if (selectedArticle) {
    return (
      <div className="flex flex-col h-full bg-white">
        {/* Header */}
        <div className="flex items-center gap-2 p-3 border-b bg-gray-50">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              onArticleSelect(null);
              setPlayingVideo(false);
            }}
            className="h-8 w-8"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium text-gray-700 truncate flex-1">
            {selectedArticle.title}
          </span>
          {!isExpanded && onExpand && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onExpand}
              className="text-xs gap-1"
              style={{ color: primaryColor }}
            >
              <ExternalLink className="h-3 w-3" />
              Expand
            </Button>
          )}
        </div>

        <ScrollArea className="flex-1">
          <div className="p-4">
            {/* Category badge */}
            {selectedArticle.category && (
              <Badge variant="secondary" className="mb-3">
                {selectedArticle.category}
              </Badge>
            )}

            {/* Title */}
            <h2 className="text-lg font-semibold text-gray-900 mb-2">
              {selectedArticle.title}
            </h2>

            {/* Description */}
            {selectedArticle.description && (
              <p className="text-sm text-gray-600 mb-4">
                {selectedArticle.description}
              </p>
            )}

            {/* Video player */}
            {selectedArticle.hasVideo && selectedArticle.videoUrl && (
              <div className="mb-4 rounded-lg overflow-hidden bg-black">
                {playingVideo ? (
                  <video
                    src={selectedArticle.videoUrl}
                    controls
                    autoPlay
                    className="w-full aspect-video"
                  >
                    Your browser does not support video playback.
                  </video>
                ) : (
                  <div 
                    className="relative w-full aspect-video cursor-pointer group"
                    onClick={() => setPlayingVideo(true)}
                  >
                    {selectedArticle.videoThumbnail ? (
                      <img 
                        src={selectedArticle.videoThumbnail} 
                        alt={selectedArticle.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gray-800 flex items-center justify-center">
                        <Play className="h-12 w-12 text-gray-400" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/40 group-hover:bg-black/50 transition-colors flex items-center justify-center">
                      <div 
                        className="h-14 w-14 rounded-full flex items-center justify-center"
                        style={{ backgroundColor: primaryColor }}
                      >
                        <Play className="h-6 w-6 text-white ml-1" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Content */}
            <div className="prose prose-sm max-w-none text-gray-700">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {selectedArticle.content}
              </ReactMarkdown>
            </div>

            {/* Tags */}
            {selectedArticle.tags && selectedArticle.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-4 pt-4 border-t">
                {selectedArticle.tags.map(tag => (
                  <Badge key={tag} variant="outline" className="text-xs">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}

            {/* Source link */}
            {selectedArticle.sourceUrl && (
              <div className="mt-4 pt-4 border-t">
                <a
                  href={selectedArticle.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm flex items-center gap-1 hover:underline"
                  style={{ color: primaryColor }}
                >
                  <ExternalLink className="h-3 w-3" />
                  View original source
                </a>
              </div>
            )}
          </div>
        </ScrollArea>
      </div>
    );
  }

  // Article list view
  return (
    <div className="flex flex-col h-full bg-gray-50">
      {/* Search bar */}
      <div className="p-3 bg-white border-b">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            placeholder="Search articles..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3">
          {/* Empty state */}
          {filteredArticles.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <FileText className="h-12 w-12 text-gray-300 mb-4" />
              {searchQuery ? (
                <>
                  <p className="text-gray-500 text-sm mb-1">No articles found</p>
                  <p className="text-gray-400 text-xs">Try a different search term</p>
                </>
              ) : (
                <p className="text-gray-500 text-sm">No help articles available</p>
              )}
            </div>
          )}

          {/* Grouped articles */}
          {Object.entries(groupedArticles).map(([category, categoryArticles]) => (
            <div key={category} className="mb-4 last:mb-0">
              <div className="text-xs font-medium text-gray-500 mb-2 px-1">
                {category}
              </div>
              <Card className="bg-white overflow-hidden">
                {categoryArticles.map((article, index) => (
                  <div
                    key={article.id}
                    className={`flex items-center gap-3 p-3 cursor-pointer hover:bg-gray-50 transition-colors ${
                      index !== categoryArticles.length - 1 ? 'border-b border-gray-100' : ''
                    }`}
                    onClick={() => onArticleSelect(article)}
                  >
                    <div className="flex-shrink-0">
                      {article.hasVideo ? (
                        <div 
                          className="h-8 w-8 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: `${primaryColor}15` }}
                        >
                          <Play className="h-4 w-4" style={{ color: primaryColor }} />
                        </div>
                      ) : (
                        <div className="h-8 w-8 rounded-lg bg-gray-100 flex items-center justify-center">
                          <FileText className="h-4 w-4 text-gray-400" />
                        </div>
                      )}
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">
                        {article.title}
                      </p>
                      {article.description && (
                        <p className="text-xs text-gray-500 truncate">
                          {article.description}
                        </p>
                      )}
                    </div>

                    <ChevronRight className="h-4 w-4 text-gray-400 flex-shrink-0" />
                  </div>
                ))}
              </Card>
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
};
