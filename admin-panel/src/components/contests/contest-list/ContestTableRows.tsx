'use client';

import { Badge } from '@/components/core/Badge';
import { RowActions, rowActionGroupLabel } from '@/components/core/RowActions';
import type { ResponsiveColumn, ResponsiveRowProps } from '@/components/core/ResponsiveTable';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useActionFeedback } from '@/hooks/useActionFeedback';
import { useConfirm } from '@/hooks/useConfirm';
import { useConfirmationCopy } from '@/hooks/useConfirmationCopy';
import { useDictionary } from '@/hooks/useDictionary';
import { Calendar, CheckCircle2, Clock, ExternalLink, Pencil, Power, Trash2 } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { formatListMomentInZone } from '@/lib/timezone';
import { ACTION_PERMISSIONS, hasEffectivePermission } from '@/lib/permission-engine';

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

type StatusVariant = 'warning' | 'neutral' | 'success';

// Why module scope: two timeline cells per contest ask for the same shape, so a
// per-cell formatter would be rebuilt for every row of both layouts.
function formatContestDate(date: Date, timezone: string | null): string {
  return formatListMomentInZone(date.toISOString(), timezone);
}

function getContestStatus(start: Date, stop: Date): { label: string; variant: StatusVariant } {
  const now = new Date();
  if (now < new Date(start)) return { label: 'Upcoming', variant: 'warning' };
  if (now > new Date(stop)) return { label: 'Ended', variant: 'neutral' };
  return { label: 'Active', variant: 'success' };
}

/**
 * The name is the identity, and the number sits under it as a reference.
 *
 * Why: an auto-increment id is not a name a reader recognises, so leading with it makes the row's
 * first column unreadable at a glance and pushes the thing being looked for one column right.
 */
function renderNameCell(contest: ContestRowData, onOpenContest: (id: number) => void): React.JSX.Element {
  const isActive = contest.is_active === true;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <button
        onClick={(event) => { event.stopPropagation(); onOpenContest(contest.id); }}
        className="flex min-w-0 items-center gap-2 truncate text-left font-medium text-foreground transition-colors hover:underline"
        title={contest.name}
      >
        {contest.name}
        <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
      </button>
      <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
        #{contest.id}
        {isActive && <CheckCircle2 className="h-3 w-3 text-primary" />}
      </span>
    </span>
  );
}

function renderStatusCell(contest: ContestRowData): React.JSX.Element {
  const status = getContestStatus(contest.start, contest.stop);
  const isActive = contest.is_active === true;
  return (
    <span className="flex items-center gap-2">
      <Badge variant={status.variant}>{status.label}</Badge>
      {isActive && <Badge>Deployed</Badge>}
    </span>
  );
}

function renderTimelineCell(contest: ContestRowData): React.JSX.Element {
  return (
    <span className="flex flex-col gap-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-2"><Calendar className="h-3 w-3" /><span>{formatContestDate(contest.start, contest.timezone)}</span></span>
      <span className="flex items-center gap-2"><Clock className="h-3 w-3" /><span>{formatContestDate(contest.stop, contest.timezone)}</span></span>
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

export function getContestRowClassName(contest: ContestRowData): string | undefined {
  return contest.is_active === true ? 'bg-primary/5' : undefined;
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

interface ContestRowActionsProps {
  contest: ContestRowData;
  permissionKeys: readonly string[];
  onSetActive: (id: number) => void;
  onEdit: (id: number) => void;
}

// Why: shared by desktop rows and mobile cards, with 44px targets kept
// in this fragment so both layouts stay touch-sized.
export function ContestRowActions({ contest, permissionKeys, onSetActive, onEdit }: ContestRowActionsProps): React.JSX.Element {
  const router = useAppRouter();
  const confirm = useConfirm();
  const { destructiveConfirm } = useConfirmationCopy();
  const runAction = useActionFeedback();
  const dict = useDictionary();
  const effective = new Set(permissionKeys);

  const handleDelete = async (): Promise<void> => {
    if (!hasEffectivePermission(effective, ACTION_PERMISSIONS.deleteContest)) return;
    if (!(await confirm(destructiveConfirm('contest')))) return;
    const result = await runAction(
      { pending: 'Deleting contest...', success: 'Contest deleted', failure: 'Failed to delete contest' },
      () => apiClient.delete(`/api/contests/${contest.id}`)
    );
    if (result?.success) router.refresh();
  };
  return (
    <RowActions
      ariaLabel={rowActionGroupLabel(dict, 'contests')}
      permissionKeys={permissionKeys}
      actions={[
        { key: 'edit', label: 'Edit', ariaLabel: `Edit ${contest.name}`, icon: Pencil, onClick: () => onEdit(contest.id), permission: ACTION_PERMISSIONS.updateContest, className: 'min-h-11 min-w-11' },
        { key: 'activate', label: 'Set Active', icon: Power, onClick: () => onSetActive(contest.id), permission: ACTION_PERMISSIONS.deployContest, showWhen: contest.is_active !== true, className: 'min-h-11 min-w-11' },
        { key: 'delete', label: 'Delete', icon: Trash2, onClick: () => { void handleDelete(); }, permission: ACTION_PERMISSIONS.deleteContest, className: 'min-h-11 min-w-11' },
      ]}
    />
  );
}
