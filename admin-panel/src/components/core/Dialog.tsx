'use client';

import { useCallback, useRef } from 'react';
import type { DialogRootChangeEventDetails } from '@base-ui/react/dialog';
import {
  Dialog as UIDialog,
  DialogContent,
  DialogDescription,
  DialogFooter as UIDialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/core/EmptyState';
import type { DismissReason } from '@/hooks/useUnsavedChangesGuard';

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean, reason: DismissReason) => void;
  title?: string;
  description?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /**
   * Refuses every dismissal while a submit is in flight. The dialog is controlled,
   * so ignoring the close request is what keeps the action's result on screen.
   */
  pending?: boolean;
  /**
   * Leaves the page behind the dialog interactive. The default is a modal dialog: an
   * overlay, a focus trap and an inert page. A panel that belongs to a control on
   * the page — the bell's own alerts — is non-modal, so the page it is read against
   * keeps its focus and its presses.
   */
  modal?: boolean;
  /**
   * A press or focus move outside the content, for a caller that owns a control the
   * dialog belongs to: preventing the event keeps that control's own toggle
   * authoritative instead of letting the dismissal and the toggle fight over one
   * gesture. Every other dismissal path is untouched.
   */
  onInteractOutside?: (event: Event) => void;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  className,
  pending = false,
  modal = true,
  onInteractOutside,
}: DialogProps) {
  const invokeRef = useRef<HTMLElement | null>(null);
  const isContentEmpty = children === null || children === undefined;

  // Why the capture: a controlled dialog has no trigger for Base UI to return focus
  // to, so a close would otherwise drop focus on the document body mid-record.
  const rememberInvoker = useCallback((): boolean => {
    if (invokeRef.current === null && document.activeElement instanceof HTMLElement) {
      invokeRef.current = document.activeElement;
    }
    return true;
  }, []);

  const restoreInvoker = useCallback((): HTMLElement | boolean => {
    const invoker = invokeRef.current;
    invokeRef.current = null;
    // Why this guard: a row action that opened the dialog can unmount while it is
    // open — a delete that removes the row, a filter that drops it — and focusing a
    // detached node is a silent no-op that would strand focus on the document body.
    return invoker?.isConnected === true ? invoker : true;
  }, []);

  const handleOpenChange = useCallback((next: boolean, details: DialogRootChangeEventDetails): void => {
    if (next) {
      onOpenChange(true, 'close');
      return;
    }
    if (pending) {
      details.cancel();
      return;
    }
    if (details.reason === 'outside-press') {
      onInteractOutside?.(details.event);
      if (details.event.defaultPrevented) {
        details.cancel();
        return;
      }
      onOpenChange(false, 'backdrop');
      return;
    }
    onOpenChange(false, details.reason === 'escape-key' ? 'escape' : 'close');
  }, [onOpenChange, onInteractOutside, pending]);

  return (
    <UIDialog modal={modal} open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={className}
        showOverlay={modal}
        initialFocus={rememberInvoker}
        finalFocus={restoreInvoker}
      >
        {(title || description) && (
          <DialogHeader>
            {title && <DialogTitle>{title}</DialogTitle>}
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
        )}
        {isContentEmpty ? <EmptyState title="No content available" description="Dialog content is empty" /> : children}
        {footer && <UIDialogFooter>{footer}</UIDialogFooter>}
      </DialogContent>
    </UIDialog>
  );
}

export { UIDialogFooter as DialogFooter };

// Why the raw parts are re-exported here: a consumer that assembles its own
// dialog body (a command palette, a confirm modal) still has to reach the
// adapter through core rather than importing the adapter itself.
export {
  Dialog as DialogRoot,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
};
