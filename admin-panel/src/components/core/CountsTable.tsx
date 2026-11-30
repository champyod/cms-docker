import Link from 'next/link';

import { CardBlock } from '@/components/core/CardBlock';
import { Sparkline } from '@/components/core/Sparkline';
import { StateChip, type StateTone } from '@/components/core/StateChip';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';

/**
 * The counts a digest page reads, ordered by urgency.
 *
 * Topic 16a (2026-11-29) decided this shape: an urgency-sorted table rather than tiles or bars, no
 * reference column because the interface states what it read and leaves the judgement to the reader,
 * a trend only where the panel stores history for it, and a way into the detail from every row.
 *
 * WHY the sort lives here: two pages that each sort their own counts is two definitions of urgent. The
 * order is a state's severity first, then the size of the count, so a destructive row is above a
 * warning above a plain number, and a zero falls to the bottom instead of owning a tile.
 */
export interface CountRow {
  readonly id: string;
  readonly label: string;
  readonly value: number | string;
  /** The stored state word, when the count has one (a service that is running, an agent reporting). */
  readonly state?: { readonly tone: StateTone; readonly label: string };
  /** Per-day counts from stored timestamps; absent or shorter than two points means no trend is drawn. */
  readonly series?: readonly number[];
  /** Where the number came from, so a row is never a dead end. */
  readonly detail?: { readonly label: string; readonly href: string };
}

const TONE_WEIGHT: Readonly<Record<StateTone, number>> = {
  destructive: 4,
  warning: 3,
  info: 2,
  neutral: 1,
  success: 1,
};

function asNumber(value: number | string): number {
  if (typeof value === 'number') return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Urgent first: severity of a stored state, then the count itself, then a stable label tie-break. */
export function sortByUrgency(rows: readonly CountRow[]): CountRow[] {
  return [...rows].sort((a, b) => {
    const weight = TONE_WEIGHT[b.state?.tone ?? 'neutral'] - TONE_WEIGHT[a.state?.tone ?? 'neutral'];
    if (weight !== 0) return weight;
    const size = asNumber(b.value) - asNumber(a.value);
    if (size !== 0) return size;
    return a.label.localeCompare(b.label);
  });
}

export function CountsTable({ counts, title }: { readonly counts: readonly CountRow[]; readonly title: string }): React.JSX.Element {
  const rows = sortByUrgency(counts);
  return (
    <CardBlock title={title} flush>
      <Table outerClassName="rounded-none border-0 bg-transparent shadow-none" className="text-sm">
        <TableHeader>
          <TableRow className="h-8 hover:bg-transparent">
            <TableHead className="h-8 px-3 text-xs font-normal text-muted-foreground">Count</TableHead>
            <TableHead className="h-8 px-3 text-right text-xs font-normal text-muted-foreground">Now</TableHead>
            <TableHead className="h-8 px-3 text-xs font-normal text-muted-foreground">Trend</TableHead>
            <TableHead className="h-8 px-3 text-xs font-normal text-muted-foreground">Open</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} className="h-8 hover:bg-secondary">
              <TableCell className="h-8 px-3 py-0 text-foreground">{row.label}</TableCell>
              <TableCell className="h-8 px-3 py-0 text-right">
                {row.state === undefined ? (
                  <span className="text-sm tabular-nums text-foreground">{row.value}</span>
                ) : (
                  <StateChip tone={row.state.tone} label={row.state.label} />
                )}
              </TableCell>
              <TableCell className="h-8 px-3 py-0">
                {row.series !== undefined && row.series.length > 1 ? (
                  <Sparkline values={row.series} label={row.label + ', last ' + row.series.length + ' days'} />
                ) : (
                  <span className="text-xs text-muted-foreground">no history</span>
                )}
              </TableCell>
              <TableCell className="h-8 px-3 py-0">
                {row.detail === undefined ? (
                  <span className="text-xs text-muted-foreground">, </span>
                ) : (
                  <Link href={row.detail.href} className="text-xs text-primary underline underline-offset-2">
                    {row.detail.label}
                  </Link>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardBlock>
  );
}
