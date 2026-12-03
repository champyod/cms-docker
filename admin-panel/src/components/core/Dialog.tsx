'use client';

import { useCallback, useRef } from 'react';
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

/**
 * Topic 18 (2026-11-30) decided the width follows the job: a confirmation opens compact, an editor
 * opens wide. Two values and no third, because a third is how a dialog ends up sized by whichever
 * page happened to need one.
 */
export type DialogWidth = 'confirm' | 'editor' | 'worktable';

const WIDTH_CLASS: Readonly<Record<DialogWidth, string>> = {
  confirm: 'sm:max-w-md',
  editor: 'sm:max-w-2xl',
  // Topic 24 (2026-12-02, W2): a dialog whose job is reading a wide data grid has its own width, so the
  // rule is a named job rather than "it felt wide".
  worktable: 'sm:max-w-5xl',
};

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
  /** The job the dialog does: a confirmation is compact, an editor is wide. Defaults to confirm. */
  width?: DialogWidth;
  /**
   * Whether the corner close control renders. A dialog that locks its dismissal while an action runs
   * passes `false`, so the control the reader can see is a control that works.
   */
  showCloseButton?: boolean;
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
  width = 'confirm',
  showCloseButton,
  onInteractOutside,
}: DialogProps) {
  const invokeRef = useRef<HTMLElement | null>(null);
  const reasonRef = useRef<DismissReason>('close');
  const isContentEmpty = children === null || children === undefined;

  // Why the capture: every dialog in the panel is opened from a controlled
  // `open` flag, so Radix has no trigger to return focus to and a close would
  // otherwise drop focus on the document body mid-record.
  const rememberInvoker = useCallback((): void => {
    if (invokeRef.current === null && document.activeElement instanceof HTMLElement) {
      invokeRef.current = document.activeElement;
    }
  }, []);

  const restoreInvoker = useCallback((event: Event): void => {
    event.preventDefault();
    const invoker = invokeRef.current;
    invokeRef.current = null;
    // Why this guard: a row action that opened the dialog can unmount while it is
    // open — a delete that removes the row, a filter that drops it — and focusing a
    // detached node is a silent no-op that would strand focus on the document body.
    if (invoker?.isConnected === true) invoker.focus();
  }, []);

  // Why the reason: Radix reports a dismissal as a bare `false`, so a form that
  // has to ask before losing its edits cannot tell Escape from the overlay, and
  // a caller that forwards the reason needs one value per dismissal path.
  const handleOpenChange = useCallback((next: boolean): void => {
    if (next) {
      reasonRef.current = 'close';
      onOpenChange(true, 'close');
      return;
    }
    if (pending) return;
    onOpenChange(false, reasonRef.current);
  }, [onOpenChange, pending]);

  return (
    <UIDialog modal={modal} open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={showCloseButton}
        className={[WIDTH_CLASS[width], className].filter(Boolean).join(' ')}
        onOpenAutoFocus={rememberInvoker}
        onCloseAutoFocus={restoreInvoker}
        onEscapeKeyDown={(): void => { reasonRef.current = 'escape'; }}
        onInteractOutside={(event): void => {
          reasonRef.current = 'backdrop';
          onInteractOutside?.(event);
        }}
      >
        {(title || description) && (
          <DialogHeader>
            {title && <DialogTitle>{title}</DialogTitle>}
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
        )}
        {/* Only the body scrolls: on a phone the dialog is a full-screen sheet, and the footer has to stay at its
            bottom rather than drift under the body with the rest of the sheet empty. */}
        {isContentEmpty ? (
          <EmptyState title="No content available" />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
        )}
        {footer && <UIDialogFooter>{footer}</UIDialogFooter>}
      </DialogContent>
    </UIDialog>
  );
}

export { UIDialogFooter as DialogFooter };

/**
 * The footer topic 18 decided: the consequence on the left, the actions on the right.
 *
 * WHY a component: a footer built per dialog is a second place where the order of consequence and
 * action gets decided, and the one dialog that puts the buttons first teaches the opposite rule.
 */
export function DialogFooterBar({ consequence, children }: { readonly consequence?: React.ReactNode; readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      {consequence === undefined ? (
        <span />
      ) : (
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{consequence}</span>
      )}
      {/* Why ml-auto: on a 448px confirmation a long consequence wraps the bar, and without this the actions
          fell under the text at the left edge instead of staying on the right, which is what topic 18 says. */}
      <span className="ml-auto flex items-center gap-2">{children}</span>
    </div>
  );
}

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