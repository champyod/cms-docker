import { Clock, FileCode, User as UserIcon } from 'lucide-react';

import { StateChip } from '@/components/core/StateChip';
import type { ResponsiveColumn } from '@/components/core/ResponsiveTable';
import type { SubmissionListItem } from '@/types';

type SubmissionResult = SubmissionListItem['submission_results'][number];

// Why module scope: built per call otherwise, and every row cell asks for the same shape.
const SUBMISSION_TIME_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function formatSubmissionDate(date: Date): string {
  return SUBMISSION_TIME_FORMAT.format(new Date(date));
}

// Why the first result only: a submission is scored per dataset, and the list
// has always summarised the first one; the record tabs show every dataset.
function firstResult(submission: SubmissionListItem): SubmissionResult | undefined {
  return submission.submission_results[0];
}

export function submissionStatus(submission: SubmissionListItem): React.JSX.Element {
  const result = firstResult(submission);
  const score = result?.score;
  // Topic 17: one state chip, and a score is a number, not a chip. Topic 9: no motion draws attention,
  // so the running states are static chips rather than a pulse.
  if (result?.compilation_outcome === 'fail') return <StateChip tone="destructive" label="Compilation Failed" />;
  if (result?.compilation_outcome === null) return <StateChip tone="info" label="Compiling" />;
  if (result?.compilation_outcome !== undefined && result.evaluation_outcome === null) {
    return <StateChip tone="info" label="Evaluating" />;
  }
  if (score === null || score === undefined) return <StateChip tone="neutral" label="Pending" />;
  return <span className="text-sm tabular-nums text-foreground">{score.toFixed(0)} / 100</span>;
}

/** 'failed' once compilation is known-failed, 'scored' once a result carries a score, else still running. */
export function submissionTerminalState(submission: SubmissionListItem): 'scored' | 'failed' | null {
  const result = firstResult(submission);
  if (result?.compilation_outcome === 'fail') return 'failed';
  if (result?.score !== null && result?.score !== undefined) return 'scored';
  return null;
}

function submissionUser(submission: SubmissionListItem): React.JSX.Element {
  return (
    <span className="flex flex-col">
      <span className="flex items-center gap-2 font-medium">
        <UserIcon className="w-3 h-3 text-muted-foreground" />
        {submission.participations.users.username}
      </span>
      <span className="text-xs text-muted-foreground ml-5">{submission.participations.contests.name}</span>
    </span>
  );
}

function submissionScore(submission: SubmissionListItem): React.JSX.Element {
  const score = firstResult(submission)?.score;
  if (score === null || score === undefined) return <span className="text-muted-foreground">, </span>;
  return <span className={score > 0 ? 'text-success' : 'text-destructive'}>{score.toFixed(0)}</span>;
}

// Why one definition: the same columns drive the desktop table and the mobile
// cards, so a cell can no longer be edited in one layout and forgotten in the
// other.
export function buildSubmissionColumns(): ResponsiveColumn<SubmissionListItem>[] {
  return [
    { key: 'id', header: 'ID', sortKey: 'id', headerClassName: 'w-24', cellClassName: 'font-mono text-muted-foreground text-xs', render: (row) => <span>#{row.id}</span> },
    { key: 'time', header: 'Time', sortKey: 'timestamp', render: (row) => (
      <span className="flex items-center gap-2 text-sm">
        <Clock className="w-3 h-3 text-muted-foreground" />
        {formatSubmissionDate(row.timestamp)}
      </span>
    ) },
    { key: 'user', header: 'User', render: (row) => submissionUser(row) },
    { key: 'task', header: 'Task', render: (row) => (
      <span className="flex items-center gap-2">
        <FileCode className="w-3 h-3 text-muted-foreground" />
        {row.tasks.name}
      </span>
    ) },
    { key: 'language', header: 'Language', cellClassName: 'font-mono text-sm', render: (row) => <span>{row.language ?? ', '}</span> },
    { key: 'status', header: 'Status', render: (row) => submissionStatus(row) },
    { key: 'score', header: 'Score', headerClassName: 'text-right', sortKey: 'score', cellClassName: 'text-right font-mono text-sm', render: (row) => submissionScore(row) },
  ];
}
