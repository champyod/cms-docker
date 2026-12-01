import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * A cell that keeps a primary fact and its reference, two ways.
 *
 * Topic 23f (2026-12-01) chose the two-line row for the dense state: density must never buy height by
 * deleting a fact. In comfortable density the reference sits on the same line after the name; in compact
 * density the two stack inside one row, so the reader keeps the reference and the rows still pack.
 *
 * WHY one component: every list with a reference did its own arrangement — some hid the reference in
 * compact, some kept a fixed gap that broke when the name wrapped, and each decided its own truncation.
 */
export interface TwoLineCellProps {
  readonly primary: ReactNode;
  readonly secondary?: ReactNode;
  readonly className?: string;
}

export function TwoLineCell({ primary, secondary, className }: TwoLineCellProps): React.JSX.Element {
  if (secondary === undefined) {
    return <span data-two-line-cell="" className={cn('block min-w-0 truncate', className)}>{primary}</span>;
  }
  return (
    <span
      data-two-line-cell=""
      className={cn('flex min-w-0 items-baseline gap-1.5 density:flex-col density:items-start density:gap-0', className)}
    >
      <span className="min-w-0 truncate">{primary}</span>
      <span className="shrink-0 text-xs text-muted-foreground density:shrink density:truncate">{secondary}</span>
    </span>
  );
}
