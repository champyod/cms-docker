'use client';

import type { ReactNode } from 'react';

import { Button } from '@/components/core/Button';
import { interpolate } from '@/lib/interpolate';

interface BulkActionBarProps {
  readonly selectedCount: number;
  /** A template carrying `{count}`; the bar owns the number so a list cannot print its own. */
  readonly countLabel: string;
  readonly clearLabel: string;
  readonly onClear: () => void;
  readonly children: ReactNode;
}

/**
 * The bar a selectable list shows once rows are checked. It owns the count and
 * the clear affordance, so a list only contributes its own actions.
 *
 * Topic 22 (2026-11-30) decided where it lives and how it behaves: above the block at page level,
 * and held to the top of the viewport while the reader scrolls the rows it acts on. The surface is
 * opaque for that reason alone — a sticky bar over scrolling rows that kept the old 5% tint would
 * print the rows through it.
 *
 * WHY the labels arrive as templates and not as literals: the count and the clear affordance are
 * the two strings every list would otherwise spell for itself, and a literal here would ship an
 * English-only bar under a Thai page. The list passes its dictionary's own strings.
 */
export function BulkActionBar({ selectedCount, countLabel, clearLabel, onClear, children }: BulkActionBarProps): React.JSX.Element | null {
  if (selectedCount === 0) return null;
  return (
    <div
      data-bulk-bar=""
      className="sticky top-0 z-20 flex flex-wrap items-center gap-3 rounded-none border border-primary/30 bg-background p-3"
    >
      <span className="text-sm font-medium text-foreground">{interpolate(countLabel, { count: selectedCount })}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <Button variant="ghost" className="ml-auto" onClick={onClear}>{clearLabel}</Button>
    </div>
  );
}
