import type { ReactNode } from 'react';

/**
 * The age of a read that has not run again.
 *
 * Topic 23e (2026-12-01) put it in a strip above the rows, inside the block, and 23e-strip drew that strip
 * as a ticket stub: the age on a stub, a perforation, the sentence on the body and the refresh as the
 * tear-off. The metaphor is what makes it read as a stale ticket rather than as an alert about an error.
 *
 * WHY one component: every surface that reads on mount can go stale, and a per-page strip grew one alert
 * band per page until the panel had four.
 */
export interface StaleStripProps {
  /** How old the read is, already formatted by the caller: the panel formats durations in one place. */
  readonly age: string;
  /** What did not fail, in the caller's words: the copy track owns this sentence. */
  readonly note: string;
  readonly refreshLabel: string;
  readonly onRefresh: () => void;
}

export function StaleStrip({ age, note, refreshLabel, onRefresh }: StaleStripProps): React.JSX.Element {
  return (
    <div data-stale-strip="" className="mb-2 flex items-stretch border border-border bg-secondary/30">
      <span className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-foreground">{age}</span>
      <span aria-hidden className="my-1 border-l border-dashed border-border" />
      <span className="flex-1 px-2 py-1.5 text-xs text-muted-foreground">{note}</span>
      <button type="button" onClick={onRefresh} className="border-l border-border px-2 py-1.5 text-xs font-medium text-foreground">
        {refreshLabel}
      </button>
    </div>
  );
}
