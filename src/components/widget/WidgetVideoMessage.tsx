import { useState } from "react";
import { Play, ExternalLink } from "lucide-react";

interface WidgetVideoMessageProps {
  videoUrl: string;
  thumbnailUrl?: string;
  title?: string;
  primaryColor: string;
}

export const WidgetVideoMessage = ({
  videoUrl,
  thumbnailUrl,
  title,
  primaryColor,
}: WidgetVideoMessageProps) => {
  const [isPlaying, setIsPlaying] = useState(false);

  // Detect video type from URL
  const getVideoType = (url: string): 'youtube' | 'vimeo' | 'direct' => {
    if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
    if (url.includes('vimeo.com')) return 'vimeo';
    return 'direct';
  };

  // Extract YouTube video ID
  const getYouTubeId = (url: string): string | null => {
    const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([^&\n?#]+)/);
    return match ? match[1] : null;
  };

  // Extract Vimeo video ID
  const getVimeoId = (url: string): string | null => {
    const match = url.match(/vimeo\.com\/(\d+)/);
    return match ? match[1] : null;
  };

  const videoType = getVideoType(videoUrl);

  const renderPlayer = () => {
    if (videoType === 'youtube') {
      const videoId = getYouTubeId(videoUrl);
      if (!videoId) return null;
      return (
        <iframe
          src={`https://www.youtube.com/embed/${videoId}?autoplay=1`}
          className="w-full aspect-video rounded-lg"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      );
    }

    if (videoType === 'vimeo') {
      const videoId = getVimeoId(videoUrl);
      if (!videoId) return null;
      return (
        <iframe
          src={`https://player.vimeo.com/video/${videoId}?autoplay=1`}
          className="w-full aspect-video rounded-lg"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      );
    }

    // Direct video
    return (
      <video
        src={videoUrl}
        controls
        autoPlay
        className="w-full aspect-video rounded-lg"
      >
        Your browser does not support video playback.
      </video>
    );
  };

  const getDefaultThumbnail = () => {
    if (videoType === 'youtube') {
      const videoId = getYouTubeId(videoUrl);
      if (videoId) return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
    }
    return null;
  };

  const effectiveThumbnail = thumbnailUrl || getDefaultThumbnail();

  if (isPlaying) {
    return (
      <div className="my-2 rounded-lg overflow-hidden bg-black">
        {renderPlayer()}
      </div>
    );
  }

  return (
    <div className="my-2">
      <div 
        className="relative rounded-lg overflow-hidden cursor-pointer group"
        onClick={() => setIsPlaying(true)}
      >
        {effectiveThumbnail ? (
          <img
            src={effectiveThumbnail}
            alt={title || 'Video'}
            className="w-full aspect-video object-cover"
          />
        ) : (
          <div className="w-full aspect-video bg-gray-800 flex items-center justify-center">
            <Play className="h-12 w-12 text-gray-400" />
          </div>
        )}
        
        {/* Overlay */}
        <div className="absolute inset-0 bg-black/40 group-hover:bg-black/50 transition-colors flex items-center justify-center">
          <div 
            className="h-12 w-12 rounded-full flex items-center justify-center shadow-lg"
            style={{ backgroundColor: primaryColor }}
          >
            <Play className="h-5 w-5 text-white ml-0.5" />
          </div>
        </div>

        {/* Title overlay */}
        {title && (
          <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/70 to-transparent">
            <p className="text-white text-xs font-medium truncate">{title}</p>
          </div>
        )}
      </div>
      
      {/* External link option */}
      <a
        href={videoUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 mt-1"
        onClick={(e) => e.stopPropagation()}
      >
        <ExternalLink className="h-3 w-3" />
        Open in new tab
      </a>
    </div>
  );
};
