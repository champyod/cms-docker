'use client';

import type { ReactNode } from 'react';

import { Button } from '@/components/core/Button';

interface BulkActionBarProps {
  readonly selectedCount: number;
  /** The noun beside the count chip, from the dictionary ("selected"; Thai uses its own noun order). */
  readonly countNoun: string;
  readonly clearLabel: string;
  readonly onClear: () => void;
  readonly children: ReactNode;
}

/**
 * The selection bar a list shows once rows are checked (DESIGN.md rows 22, 22a and 30).
 *
 * It sits above the block at page level and sticks to the viewport top while its rows scroll, on
 * an opaque ground. The count is a 24px square accent chip followed by its noun, a 24px rule
 * separates the count from the actions, the actions keep their own 32/44px height, and the clear
 * control sits at the far end. The bar is 48px on a fine pointer and 60px on a coarse one.
 */
export function BulkActionBar({ selectedCount, countNoun, clearLabel, onClear, children }: BulkActionBarProps): React.JSX.Element | null {
  if (selectedCount === 0) return null;
  return (
    <div
      data-bulk-bar=""
      className="sticky top-0 z-20 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border border-border bg-background px-3 py-2 coarse:min-h-15"
    >
      <span
        data-bulk-count=""
        className="inline-flex h-6 min-w-6 items-center justify-center bg-primary px-1 text-xs font-bold text-primary-foreground"
      >
        {selectedCount}
      </span>
      <span className="text-sm text-foreground">{countNoun}</span>
      <span aria-hidden="true" className="h-6 w-px bg-border" />
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <Button variant="ghost" className="ml-auto" onClick={onClear}>{clearLabel}</Button>
    </div>
  );
}
