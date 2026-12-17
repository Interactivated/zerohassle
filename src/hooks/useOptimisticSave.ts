import { useCallback, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";

interface UseOptimisticSaveOptions<T> {
  onSave: (data: T) => Promise<void>;
  onRollback?: (previousData: T) => void;
  successMessage?: string;
  errorMessage?: string;
}

interface UseOptimisticSaveReturn<T> {
  saveOptimistically: (
    currentData: T,
    updatedData: T,
    showToast?: boolean
  ) => Promise<boolean>;
  isSaving: boolean;
  lastSavedData: T | null;
}

/**
 * Hook for handling optimistic updates with automatic rollback on failure.
 * Immediately updates UI while saving in the background.
 */
export function useOptimisticSave<T>({
  onSave,
  onRollback,
  successMessage = "Changes saved",
  errorMessage = "Failed to save changes",
}: UseOptimisticSaveOptions<T>): UseOptimisticSaveReturn<T> {
  const [isSaving, setIsSaving] = useState(false);
  const lastSavedDataRef = useRef<T | null>(null);
  const { toast } = useToast();

  const saveOptimistically = useCallback(
    async (
      currentData: T,
      updatedData: T,
      showToast = true
    ): Promise<boolean> => {
      // Store current state for potential rollback
      const previousData = currentData;
      
      // Start saving indicator (subtle, doesn't block UI)
      setIsSaving(true);

      try {
        // Perform the actual save
        await onSave(updatedData);
        
        // Update last saved reference
        lastSavedDataRef.current = updatedData;
        
        if (showToast) {
          toast({
            title: "Saved",
            description: successMessage,
          });
        }
        
        return true;
      } catch (error) {
        console.error("Optimistic save failed:", error);
        
        // Rollback to previous state
        if (onRollback) {
          onRollback(previousData);
        }
        
        toast({
          title: "Error",
          description: errorMessage,
          variant: "destructive",
        });
        
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [onSave, onRollback, successMessage, errorMessage, toast]
  );

  return {
    saveOptimistically,
    isSaving,
    lastSavedData: lastSavedDataRef.current,
  };
}
