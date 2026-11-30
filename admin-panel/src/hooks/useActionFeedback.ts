'use client';

import { useCallback } from 'react';
import { toast } from 'sonner';

interface ActionOutcome {
  success: boolean;
  error?: string;
}

/** A reversal the reader can take straight from the snackbar, e.g. toggling an action back. */
interface FeedbackUndo {
  readonly label: string;
  readonly onClick: () => void;
}

interface FeedbackLabels {
  pending: string;
  success: string;
  failure: string;
  description?: string;
  /**
   * Topic 21 (2026-11-30, F3): the outcome of an action is a snackbar at the corner, and where the
   * action can be reversed the reversal rides on that snackbar instead of being a second trip through
   * the page.
   */
  undo?: FeedbackUndo;
}

// One pending → success/error flow for button actions, so copy and
// toast lifecycle stay consistent instead of hand-rolled per call site.
export function useActionFeedback(): <T extends ActionOutcome>(
  labels: FeedbackLabels,
  action: () => Promise<T>,
) => Promise<T | null> {
  return useCallback(async <T extends ActionOutcome>(
    labels: FeedbackLabels,
    action: () => Promise<T>,
  ): Promise<T | null> => {
    const id = toast.loading(labels.pending);
    try {
      const result = await action();
      if (result.success) {
        toast.success(labels.success, {
          id,
          description: labels.description,
          action: labels.undo === undefined ? undefined : { label: labels.undo.label, onClick: labels.undo.onClick },
        });
      }
      else toast.error(result.error ?? labels.failure, { id });
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : labels.failure, { id });
      return null;
    }
  }, []);
}
