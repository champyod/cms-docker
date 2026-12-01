import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * The row an empty block states its emptiness in.
 *
 * Topic 23a (2026-11-30) keeps the block's table and its header; topic 23a-copy (2026-12-01) decided what
 * that row says: the absence, and the control. One sentence, then the action — no explanation line, because
 * a reader who can create the thing does not need to be told what it is before being offered the button.
 *
 * WHY one component: every list wrote its own centred padding, its own muted sentence and its own button
 * size, and three of them wrote a description the owner had already removed elsewhere.
 */
export interface EmptyRowProps {
  /** The absence, in the panel's dry voice. It is a sentence, not a label. */
  readonly sentence: string;
  /** The control's label; omitted on a list whose emptiness the reader cannot act on. */
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly colSpan: number;
}

export function EmptyRow({ sentence, actionLabel, onAction, colSpan }: EmptyRowProps): React.JSX.Element {
  return (
    <tr data-empty-row="">
      <td colSpan={colSpan} className={cn('px-3 py-8 text-center')}>
        <span className="text-sm text-foreground">{sentence}</span>
        {actionLabel !== undefined && onAction !== undefined && (
          <span className="mt-3 flex justify-center">
            <button type="button" onClick={onAction} className="h-8 border border-border bg-secondary px-2.5 text-xs font-medium text-foreground">
              {actionLabel}
            </button>
          </span>
        )}
      </td>
    </tr>
  );
}
