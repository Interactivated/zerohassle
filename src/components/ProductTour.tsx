import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { X, ChevronLeft, ChevronRight, Sparkles, Palette, Bot, FileText, Code, Users, CheckCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface TourStep {
  id: string;
  target: string; // Tab value to switch to
  title: string;
  description: string;
  icon: React.ReactNode;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: "general",
    target: "general",
    title: "General Settings",
    description: "Start by configuring your widget's basic information like domain, title, and greeting message. This is what your visitors will see first!",
    icon: <Sparkles className="w-6 h-6" />,
  },
  {
    id: "appearance",
    target: "appearance",
    title: "Appearance",
    description: "Customize the look and feel of your widget. Choose your brand color and position it where it works best for your site.",
    icon: <Palette className="w-6 h-6" />,
  },
  {
    id: "ai",
    target: "ai",
    title: "AI Configuration",
    description: "Give your AI assistant a name and personality. Tell it about your business so it can help customers effectively.",
    icon: <Bot className="w-6 h-6" />,
  },
  {
    id: "knowledge",
    target: "knowledge",
    title: "Knowledge Sources",
    description: "Upload files or sync your website content to train the AI on your products and services. The more it knows, the better it helps!",
    icon: <FileText className="w-6 h-6" />,
  },
  {
    id: "integration",
    target: "integration",
    title: "Integration",
    description: "Copy the embed code to add the widget to your website. It's just a single script tag - super easy!",
    icon: <Code className="w-6 h-6" />,
  },
];

interface ProductTourProps {
  isOpen: boolean;
  onClose: () => void;
  onTabChange: (tab: string) => void;
  widgetTitle?: string;
}

export function ProductTour({ isOpen, onClose, onTabChange, widgetTitle }: ProductTourProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  const step = TOUR_STEPS[currentStep];
  const isFirstStep = currentStep === 0;
  const isLastStep = currentStep === TOUR_STEPS.length - 1;
  const progress = ((currentStep + 1) / TOUR_STEPS.length) * 100;

  // Switch to the correct tab when step changes
  useEffect(() => {
    if (isOpen && step) {
      onTabChange(step.target);
    }
  }, [currentStep, isOpen, step, onTabChange]);

  const handleNext = useCallback(() => {
    if (isAnimating) return;
    setIsAnimating(true);
    
    if (isLastStep) {
      onClose();
    } else {
      setCurrentStep((prev) => prev + 1);
    }
    
    setTimeout(() => setIsAnimating(false), 300);
  }, [isAnimating, isLastStep, onClose]);

  const handlePrev = useCallback(() => {
    if (isAnimating || isFirstStep) return;
    setIsAnimating(true);
    setCurrentStep((prev) => prev - 1);
    setTimeout(() => setIsAnimating(false), 300);
  }, [isAnimating, isFirstStep]);

  const handleSkip = useCallback(() => {
    onClose();
  }, [onClose]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        handleNext();
      } else if (e.key === "ArrowLeft") {
        handlePrev();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleNext, handlePrev, onClose]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm"
            onClick={handleSkip}
          />

          {/* Tour Card */}
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: "spring", duration: 0.5 }}
              className="pointer-events-auto w-full max-w-md"
            >
              <div className="relative max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border bg-card p-6 shadow-2xl">
              {/* Close button */}
              <button
                onClick={handleSkip}
                className="absolute right-4 top-4 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                aria-label="Close tour"
              >
                <X className="w-5 h-5" />
              </button>

              {/* Progress bar */}
              <div className="mb-6">
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <motion.div
                    className="h-full bg-primary rounded-full"
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Step {currentStep + 1} of {TOUR_STEPS.length}
                </p>
              </div>

              {/* Content */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={step.id}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-4"
                >
                  {/* Icon */}
                  <div className="flex items-center justify-center w-14 h-14 rounded-xl bg-primary/10 text-primary">
                    {step.icon}
                  </div>

                  {/* Title */}
                  <div>
                    <h3 className="text-xl font-bold">{step.title}</h3>
                    {widgetTitle && currentStep === 0 && (
                      <p className="text-sm text-muted-foreground mt-1">
                        Setting up "{widgetTitle}"
                      </p>
                    )}
                  </div>

                  {/* Description */}
                  <p className="text-muted-foreground leading-relaxed">
                    {step.description}
                  </p>

                  {/* Step indicators */}
                  <div className="flex items-center justify-center gap-2 pt-2">
                    {TOUR_STEPS.map((_, index) => (
                      <button
                        key={index}
                        onClick={() => {
                          if (!isAnimating) {
                            setCurrentStep(index);
                          }
                        }}
                        className={cn(
                          "w-2 h-2 rounded-full transition-all duration-300",
                          index === currentStep
                            ? "bg-primary w-6"
                            : index < currentStep
                            ? "bg-primary/50"
                            : "bg-muted-foreground/30"
                        )}
                        aria-label={`Go to step ${index + 1}`}
                      />
                    ))}
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Navigation */}
              <div className="flex items-center justify-between mt-6 pt-4 border-t">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handlePrev}
                  disabled={isFirstStep || isAnimating}
                  className="gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Back
                </Button>

                <div className="flex items-center gap-2">
                  {!isLastStep && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleSkip}
                    >
                      Skip tour
                    </Button>
                  )}
                  <Button
                    onClick={handleNext}
                    disabled={isAnimating}
                    size="sm"
                    className="gap-1"
                  >
                    {isLastStep ? (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        Get Started
                      </>
                    ) : (
                      <>
                        Next
                        <ChevronRight className="w-4 h-4" />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
