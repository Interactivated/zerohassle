import { useState, useEffect } from "react";
import { Progress } from "@/components/ui/progress";
import { Search, Brain, Sparkles, Database, Loader2 } from "lucide-react";

interface AiThinkingIndicatorProps {
  primaryColor?: string;
  isSearching?: boolean;
}

const THINKING_PHASES = [
  { icon: Brain, text: "Analyzing your question...", duration: 1500 },
  { icon: Database, text: "Searching knowledge base...", duration: 2500 },
  { icon: Search, text: "Finding relevant products...", duration: 2000 },
  { icon: Sparkles, text: "Preparing response...", duration: 1500 },
];

export const AiThinkingIndicator = ({ 
  primaryColor = "#F58220",
  isSearching = true 
}: AiThinkingIndicatorProps) => {
  const [currentPhase, setCurrentPhase] = useState(0);
  const [progress, setProgress] = useState(0);
  const [phaseProgress, setPhaseProgress] = useState(0);

  useEffect(() => {
    if (!isSearching) return;

    // Calculate total duration
    const totalDuration = THINKING_PHASES.reduce((acc, phase) => acc + phase.duration, 0);
    
    // Progress animation
    const progressInterval = setInterval(() => {
      setProgress((prev) => {
        const newProgress = prev + 1;
        return newProgress > 95 ? 95 : newProgress; // Cap at 95% until complete
      });
    }, totalDuration / 95);

    // Phase progress animation (individual bar within phase)
    const phaseProgressInterval = setInterval(() => {
      setPhaseProgress((prev) => {
        const newProgress = prev + 2;
        return newProgress > 100 ? 100 : newProgress;
      });
    }, THINKING_PHASES[currentPhase]?.duration / 50 || 50);

    // Phase transition
    const phaseTimer = setTimeout(() => {
      if (currentPhase < THINKING_PHASES.length - 1) {
        setCurrentPhase((prev) => prev + 1);
        setPhaseProgress(0);
      }
    }, THINKING_PHASES[currentPhase]?.duration || 2000);

    return () => {
      clearInterval(progressInterval);
      clearInterval(phaseProgressInterval);
      clearTimeout(phaseTimer);
    };
  }, [isSearching, currentPhase]);

  const CurrentIcon = THINKING_PHASES[currentPhase]?.icon || Brain;
  const currentText = THINKING_PHASES[currentPhase]?.text || "Processing...";

  return (
    <div className="flex justify-start">
      <div 
        className="rounded-lg px-4 py-3 min-w-[240px] max-w-[85%]"
        style={{ backgroundColor: "#f3f4f6", color: "#1f2937" }}
      >
        <div className="text-xs font-semibold text-gray-600 mb-2">🤖 AI Assistant</div>
        
        {/* Current thinking phase */}
        <div className="flex items-center gap-2 mb-3">
          <div 
            className="p-1.5 rounded-full animate-pulse"
            style={{ backgroundColor: `${primaryColor}20` }}
          >
            <CurrentIcon 
              className="h-4 w-4 animate-spin" 
              style={{ color: primaryColor, animationDuration: '2s' }} 
            />
          </div>
          <span className="text-sm font-medium" style={{ color: primaryColor }}>
            {currentText}
          </span>
        </div>

        {/* Phase progress bar */}
        <div className="space-y-1.5">
          <Progress 
            value={phaseProgress} 
            className="h-1.5"
            style={{ 
              '--progress-background': `${primaryColor}20`,
              '--progress-foreground': primaryColor 
            } as React.CSSProperties}
          />
          
          {/* Progress dots indicating phases */}
          <div className="flex justify-between px-0.5">
            {THINKING_PHASES.map((phase, idx) => (
              <div
                key={idx}
                className={`h-1.5 w-1.5 rounded-full transition-all duration-300 ${
                  idx <= currentPhase ? 'scale-100' : 'scale-75 opacity-40'
                }`}
                style={{ 
                  backgroundColor: idx <= currentPhase ? primaryColor : '#d1d5db'
                }}
              />
            ))}
          </div>
        </div>
        
        {/* Overall progress text */}
        <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
          <span>Step {currentPhase + 1} of {THINKING_PHASES.length}</span>
          <span>{Math.round(progress)}%</span>
        </div>
      </div>
    </div>
  );
};
