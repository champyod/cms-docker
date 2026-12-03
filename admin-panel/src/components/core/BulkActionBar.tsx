'use client';

import type { ReactNode } from 'react';

import { Button } from '@/components/core/Button';

interface BulkActionBarProps {
  readonly selectedCount: number;
  /** The noun for one selected row, already pluralised by the dictionary: "row" / "rows". */
  readonly countNoun: string;
  readonly clearLabel: string;
  readonly onClear: () => void;
  readonly children: ReactNode;
}

/**
 * The bar a selectable list shows once rows are checked. It owns the count and the clear affordance, so
 * a list only contributes its own actions.
 *
 * Topic 22 (2026-11-30) decided where it lives: above the block, held to the top of the viewport while the
 * reader scrolls the rows it acts on, and opaque for that reason alone — a sticky bar over scrolling rows
 * that kept the old 5% tint printed the rows through it.
 *
 * Topic 22a (2026-12-01) decided its size and shape: 44px tall, the count as a square chip on the accent
 * followed by its noun, a rule after the count, the actions at 32px, and the dismiss at the far end. The
 * chip is what tells a reader a mode is active; the old plain sentence read like a row label.
 *
 * WHY the noun arrives from the dictionary: the count is the one string every list would otherwise spell
 * for itself, and a literal here would ship an English-only bar under a Thai page.
 */
export function BulkActionBar({ selectedCount, countNoun, clearLabel, onClear, children }: BulkActionBarProps): React.JSX.Element | null {
  if (selectedCount === 0) return null;
  return (
    <div
      data-bulk-bar=""
      /* WHY min-h-11 and not h-11: the bar wraps its content, and a fixed 44px box let the wrapped line paint
         over the rows below (seen at 400px on 2026-12-03). The decided 44px is the resting height, which min-height
         keeps; when the bar has to wrap on a phone, it grows instead of spilling. */
      className="sticky top-0 z-20 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-none border border-border bg-background px-3 py-1.5"
    >
      <span data-bulk-count="" className="inline-flex h-6 min-w-6 items-center justify-center bg-primary px-1.5 text-xs font-bold text-primary-foreground">
        {selectedCount}
      </span>
      <span className="text-sm text-foreground">{countNoun}</span>
      <span aria-hidden className="h-5 w-px bg-border" />
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <Button variant="ghost" className="ml-auto" onClick={onClear}>{clearLabel}</Button>
    </div>
  );
}
