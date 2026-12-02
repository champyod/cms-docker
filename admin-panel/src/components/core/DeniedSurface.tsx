import type { ReactNode } from 'react';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';

/**
 * A block the reader may not see.
 *
 * Topic 23d (2026-12-01) decided the shape and the owner rejected the icon-plus-text version: the block
 * keeps its frame and its table header, three rows are drawn as redacted ink bars, and a mark sits over
 * them — a keyhole cut into a square ink plate with the key beside it. Nothing explains the permission,
 * because that is a developer's note rather than the reader's information (row 23d-copy carries the words).
 *
 * WHY one component: a denial drawn per page is a second vocabulary for "you may not see this", and the
 * first one that grew an explanatory sentence would teach readers to expect one everywhere.
 */
export interface DeniedSurfaceProps {
  /** The block's own name, so the reader knows which block is withheld. */
  readonly title: ReactNode;
  /** The column names, so the reader still learns what a row would hold. */
  readonly headers: readonly ReactNode[];
  /**
   * The phrase stamped on the mark. It arrives from the caller because the words are decided separately
   * from the drawing; the component never invents a sentence of its own.
   */
  readonly label: string;
  /**
   * The block's own state word, shown beside its title.
   *
   * WHY it is separate from `label`: the stamp already carries the decided phrase, and repeating the same
   * words in the header made the block say "Behind the rope" twice — visible in the first in-situ render
   * (2026-12-03). A caller that needs a state word passes one; a block that has none passes nothing.
   */
  readonly aside?: ReactNode;
  /** How many redacted rows to draw. Three is the decided default. */
  readonly rows?: number;
}

const REDACTION_WIDTHS = [62, 48, 55] as const;

/** The mark: a keyhole in a square plate, the key beside it. Pure geometry, no icon set. */
function KeyholeMark(): React.JSX.Element {
  return (
    <div aria-hidden className="flex items-center gap-2">
      <div className="relative h-14 w-14 border-2 border-primary bg-card">
        <div className="absolute left-1/2 top-2 h-4 w-4 -translate-x-1/2 border-2 border-primary" />
        <div className="absolute left-1/2 top-5 h-6 w-2 -translate-x-1/2 bg-primary" />
      </div>
      <div className="flex items-center">
        <div className="h-6 w-1.5 bg-primary" />
        <div className="h-2 w-2 bg-primary" />
      </div>
    </div>
  );
}

export function DeniedSurface({ title, headers, label, aside, rows = 3 }: DeniedSurfaceProps): React.JSX.Element {
  const rowCount = Math.max(1, Math.min(rows, REDACTION_WIDTHS.length));
  return (
    <section data-denied-surface="" className="rounded-none border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-medium text-foreground">{title}</h2>
        {aside !== undefined && <span className="text-xs text-muted-foreground">{aside}</span>}
      </div>
      <div className="relative">
        <Table outerClassName="rounded-none border-0 bg-transparent shadow-none" className="text-sm">
          <TableHeader>
            <TableRow className="h-8 hover:bg-transparent">
              {headers.map((header, index) => (
                <TableHead key={index} className="h-8 px-3 text-xs font-normal text-muted-foreground">{header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rowCount }).map((_, index) => (
              <TableRow key={index} className="h-10 hover:bg-transparent">
                <TableCell className="px-3 py-2">
                  <div className="h-3.5 bg-foreground" style={{ width: REDACTION_WIDTHS[index] + '%' }} />
                </TableCell>
                <TableCell className="px-3 py-2"><div className="h-3 w-32 bg-muted-foreground/40" /></TableCell>
                <TableCell className="px-3 py-2"><div className="h-4 w-16 border border-border" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <KeyholeMark />
          <span className="inline-flex items-center border-2 border-primary bg-card px-2 py-0.5 text-xs font-bold uppercase tracking-[0.18em] text-primary">
            {label}
          </span>
        </div>
      </div>
    </section>
  );
}
