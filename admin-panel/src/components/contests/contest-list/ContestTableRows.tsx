'use client';

import { RecordIdentityCell } from '@/components/core/RecordIdentityCell';
import { StateChip, type StateTone } from '@/components/core/StateChip';
import type { ResponsiveColumn, ResponsiveRowProps } from '@/components/core/ResponsiveTable';
import { formatListMomentInZone } from '@/lib/timezone';

export interface ContestRowData {
  id: number;
  name: string;
  is_active: boolean;
  start: Date;
  stop: Date;
  /** The row's own contest zone: a list of contests shows each contest's wall clocks in its zone. */
  timezone: string | null;
  _count?: { contest_tasks: number; participations: number };
}



// Why module scope: two timeline cells per contest ask for the same shape, so a
// per-cell formatter would be rebuilt for every row of both layouts.
function formatContestDate(date: Date, timezone: string | null): string {
  return formatListMomentInZone(date.toISOString(), timezone);
}

function getContestStatus(start: Date, stop: Date): { label: string; tone: StateTone } {
  const now = new Date();
  if (now < new Date(start)) return { label: 'Upcoming', tone: 'warning' };
  if (now > new Date(stop)) return { label: 'Ended', tone: 'neutral' };
  return { label: 'Active', tone: 'success' };
}

/**
 * The name is the identity, and the number sits under it as a reference.
 *
 * Why: an auto-increment id is not a name a reader recognises, so leading with it makes the row's
 * first column unreadable at a glance and pushes the thing being looked for one column right.
 */
function renderNameCell(contest: ContestRowData, onOpenContest: (id: number) => void): React.JSX.Element {
  // Topic 17 with the owner's 2026-11-29 amendment to row 7: the shared identity cell, 40px, id beneath.
  return (
    <RecordIdentityCell
      name={contest.name}
      reference={'#' + contest.id}
      active={contest.is_active === true}
      onOpen={() => onOpenContest(contest.id)}
    />
  );
}

/** Topic 17: one state, one chip. The deployed flag is the identity cell's marker, not a second chip. */
function renderStatusCell(contest: ContestRowData): React.JSX.Element {
  const status = getContestStatus(contest.start, contest.stop);
  return <StateChip tone={status.tone} label={status.label} />;
}

/** Topic 17: a date range states dates only, one line, no icons repeating what the column header says. */
function renderTimelineCell(contest: ContestRowData): React.JSX.Element {
  return (
    <span className="text-xs text-muted-foreground">
      {formatContestDate(contest.start, contest.timezone)} to {formatContestDate(contest.stop, contest.timezone)}
    </span>
  );
}

/** Right alignment for the columns a reader compares down, so the digits line up under each other. */
const NUMERIC = 'text-right';

// Why: one column definition drives desktop rows and mobile cards, so
// the two layouts cannot drift apart.
export function buildContestColumns(onOpenContest: (id: number) => void): ResponsiveColumn<ContestRowData>[] {
  return [
    { key: 'name', header: 'Contest', sortKey: 'name', render: (contest) => renderNameCell(contest, onOpenContest) },
    { key: 'timeline', header: 'Runs', sortKey: 'start', render: renderTimelineCell },
    { key: 'status', header: 'State', sortKey: 'is_active', render: renderStatusCell },
    // Why last and right-aligned: the two sizes are the only numbers a reader compares down a
    // column, so they sit adjacent where the eye can scan them without crossing the row.
    { key: 'tasks', header: 'Tasks', sortKey: 'tasks', headerClassName: NUMERIC, cellClassName: NUMERIC, render: (contest) => <span className="text-xs tabular-nums text-muted-foreground">{contest._count?.contest_tasks ?? 0}</span> },
    { key: 'participants', header: 'Entries', sortKey: 'participants', headerClassName: NUMERIC, cellClassName: NUMERIC, render: (contest) => <span className="text-xs tabular-nums text-muted-foreground">{contest._count?.participations ?? 0}</span> },
  ];
}

// The deployed fact is stated once, by the identity cell's marker; a row tint was a second encoding of
// the same flag, so it is gone (one fact, one place).
export function getContestRowClassName(): string | undefined {
  return undefined;
}

// Why: j/k navigation queries [data-shortcut-row]; without this prop
// the migrated contest list is invisible to the shortcut handler. The row
// itself is an activation target too, matching the other record lists.
export function getContestRowProps(contest: ContestRowData, onOpenContest: (id: number) => void): ResponsiveRowProps {
  return {
    'data-shortcut-row': contest.id,
    className: 'cursor-pointer',
    tabIndex: 0,
    onClick: () => onOpenContest(contest.id),
    onKeyDown: (event) => {
      if (event.key === 'Enter' && event.target === event.currentTarget) onOpenContest(contest.id);
    },
  };
}
