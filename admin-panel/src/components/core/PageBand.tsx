import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * A page band: the ruled strip a page uses to own its query or its identity.
 *
 * WHY this exists: topic 16 (2026-11-29) decided the page owns the query and the identity. Filters
 * and the count ride a band above the block, identity facts ride a band under the tabs, and a card
 * holds content only. One component draws both bands, so the two cannot drift into different rules.
 *
 * The band is not a card: no offset, no header bar, one rule above and below. A card that carried
 * filters would give the block ownership of something the page decides.
 */
export interface PageBandProps {
  readonly children: ReactNode;
  /** The count, or the value that belongs at the far end of the band. */
  readonly aside?: ReactNode;
  readonly className?: string;
}

export function PageBand({ children, aside, className }: PageBandProps): React.JSX.Element {
  return (
    <div
      data-band="page"
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-y border-border bg-secondary/40 px-3 py-2',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
      {aside === undefined ? null : <div className="flex shrink-0 items-center gap-2">{aside}</div>}
    </div>
  );
}

export interface FactEntry {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
}

export interface FactsBandProps {
  readonly facts: readonly FactEntry[];
  readonly className?: string;
}

/** Identity facts as one ruled band under the tabs: label above value, read once, never framed. */
export function FactsBand({ facts, className }: FactsBandProps): React.JSX.Element {
  return (
    <dl
      data-band="facts"
      className={cn(
        'grid grid-cols-2 gap-x-4 gap-y-2 border-y border-border bg-secondary/40 px-3 py-2 sm:grid-cols-3 xl:grid-cols-6',
        className,
      )}
    >
      {facts.map((fact) => (
        <div key={fact.id} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{fact.label}</dt>
          <dd className="break-words text-sm font-medium text-foreground">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
