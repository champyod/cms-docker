'use client';

import { FileCode, HelpCircle } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useState } from 'react';

import { BulkActionBar } from '@/components/core/BulkActionBar';
import { EmptyState } from '@/components/core/EmptyState';
import { ReasonDialog } from '@/components/core/ReasonDialog';
import type { ResponsiveColumn } from '@/components/core/ResponsiveTable';
import { buildSelectionColumn } from '@/components/core/SelectionColumn';
import { RecordList } from '@/components/list/RecordList';
import { RecordListPager } from '@/components/list/RecordListPager';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useDictionary } from '@/hooks/useDictionary';
import { useListSelection } from '@/hooks/useListSelection';
import { useReasonPrompt } from '@/hooks/useReasonPrompt';
import { useSyncedState } from '@/hooks/useSyncedState';
import type { Dictionary } from '@/lib/dictionary';
import { buildRoute } from '@/lib/navigation/routes';
import type { ListSortInput } from '@/lib/list-sorting';
import type { SubmissionListItem } from '@/types';

import { buildSubmissionColumns } from './submissionColumns';
import { BatchRecalcBar, SubmissionBulkActions } from './BatchRecalcBar';
import { SubmissionFiltersCard, type SubmissionFilters } from './SubmissionFiltersCard';
import { SubmissionRequeueToasts } from './SubmissionRequeueToasts';

export type { SubmissionFilters };

export interface SubmissionListProps {
  readonly initialSubmissions: readonly SubmissionListItem[];
  readonly totalPages: number;
  readonly currentPage: number;
  readonly initialSort?: ListSortInput;
  /**
   * The active narrowing. Optional because the list is also rendered without one, and
   * an absent filter means "everything" rather than "nothing".
   */
  readonly filters?: SubmissionFilters;
  /**
   * Whether the reader may requeue, single or in bulk. Resolved on the server from the
   * same four keys both requeue paths gate on, so neither control can appear to someone
   * the action would refuse.
   */
  readonly canRecalculate?: boolean;
  /**
   * Whether the reader may flip the official flag. Resolved from `submission:update`, the
   * key `toggleSubmissionOfficial` re-checks on every call.
   */
  readonly canOfficial?: boolean;
  /**
   * Whether the reader may write the comment field in bulk. Resolved from the same
   * `submission:update` key the bulk comment actions re-check on every call.
   */
  readonly canComment?: boolean;
}

function recordHref(locale: string, submission: SubmissionListItem): string {
  return buildRoute(locale, 'evaluation.submission-record', { id: submission.id });
}

function SubmissionListHeader({ locale, currentPage, totalPages }: {
  locale: string;
  currentPage: number;
  totalPages: number;
}): React.JSX.Element {
  const dict = useDictionary();
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Link href={`${buildRoute(locale, 'system.docs')}#submissions`} className="flex h-11 w-11 items-center justify-center p-1 hover:bg-accent hover:text-accent-foreground rounded-none transition-colors text-muted-foreground hover:text-primary" title={dict.docs.viewDocumentation}>
        <HelpCircle className="w-4 h-4" />
      </Link>
      <div className="text-sm text-muted-foreground">
        Page {currentPage} of {totalPages}
      </div>
    </div>
  );
}

// Why one fragment for the size: the desktop row and the mobile card render the same
// cluster, so a per-layout target would drift the two apart.

/**
 * The checkbox cell of a selectable column, with the shift-range wiring around it:
 * the range is applied on pointer-down so the end row's own toggle cannot fight it,
 * and the click that follows is cancelled only when a range was actually taken.
 */
function withShiftSelection(
  column: ResponsiveColumn<SubmissionListItem>,
  onSelectorPointerDown: (event: React.PointerEvent<HTMLSpanElement>, submission: SubmissionListItem) => void,
  onSelectorClickCapture: (event: React.MouseEvent<HTMLSpanElement>) => void,
): ResponsiveColumn<SubmissionListItem> {
  return {
    ...column,
    render: (submission) => (
      <span
        onPointerDown={(event) => onSelectorPointerDown(event, submission)}
        onClickCapture={onSelectorClickCapture}
      >
        {column.render(submission)}
      </span>
    ),
  };
}

export function SubmissionList({ initialSubmissions, totalPages, currentPage, initialSort, filters = {}, canRecalculate = false, canOfficial = false, canComment = false }: SubmissionListProps): React.JSX.Element {
  const [submissions] = useSyncedState(initialSubmissions);
  const pathname = usePathname();
  const locale = pathname.split('/')[1] || 'en';
  const router = useAppRouter();
  const dict = useDictionary();
  const reasonPrompt = useReasonPrompt();
  const submissionIds = submissions.map((submission) => submission.id);
  const selection = useListSelection('submissions.list', submissionIds);
  const [shiftRangeApplied, setShiftRangeApplied] = useState(false);

  // Why the reason dialog instead of a bare confirm: the server requires the
  // justification on every requeue, and the dialog that collects it carries the
  // same confirmation copy the single-submission control has always shown.
  const handleSelectorPointerDown = (
    event: React.PointerEvent<HTMLSpanElement>,
    submission: SubmissionListItem,
  ): void => {
    setShiftRangeApplied(false);
    if (!event.shiftKey || selection.anchorId === null) return;
    setShiftRangeApplied(selection.toggleRange(selection.anchorId, submission.id));
  };

  const handleSelectorClickCapture = (event: React.MouseEvent<HTMLSpanElement>): void => {
    const rangeTaken = shiftRangeApplied && event.shiftKey;
    setShiftRangeApplied(false);
    if (rangeTaken) event.preventDefault();
  };

  const toggleOneRespectingShift = (id: number, checked: boolean): void => {
    if (shiftRangeApplied) return;
    selection.toggleOne(id, checked);
  };

  const columns: ResponsiveColumn<SubmissionListItem>[] = [
    withShiftSelection(
      buildSelectionColumn<SubmissionListItem>({
        getRowId: (submission) => submission.id,
        selectedIds: selection.selectedIds,
        allSelected: selection.allSelected,
        partlyChecked: selection.someSelected,
        selectAllLabel: 'Select all submissions',
        selectRowLabel: (submission) => `Select submission ${submission.id}`,
        onToggleAll: selection.toggleAll,
        onToggleOne: toggleOneRespectingShift,
      }),
      handleSelectorPointerDown,
      handleSelectorClickCapture,
    ),
    ...buildSubmissionColumns(),
  ];

  const handlePageChange = (newPage: number): void => {
    const url = new URL(window.location.href);
    url.searchParams.set('page', newPage.toString());
    router.push(url.toString());
  };

  const applySort = (next: ListSortInput): void => {
    const url = new URL(window.location.href);
    if (next !== null && next !== undefined) {
      url.searchParams.set('sort', next.key);
      url.searchParams.set('dir', next.direction);
    } else {
      url.searchParams.delete('sort');
      url.searchParams.delete('dir');
    }
    url.searchParams.set('page', '1');
    router.push(url.toString());
  };

  // Why page resets here too: page 4 of the unfiltered list is not page 4 of a narrowed
  // one, so keeping it would show an empty page that looks like "no matches".
  const applyFilters = (next: SubmissionFilters): void => {
    const url = new URL(window.location.href);
    const narrowing: readonly (readonly [string, string | number | undefined])[] = [
      ['contest', next.contestId],
      ['task', next.taskId],
      ['user', next.userId],
      ['search', next.search],
    ];
    for (const [key, value] of narrowing) {
      if (value === undefined || value === '') url.searchParams.delete(key);
      else url.searchParams.set(key, String(value));
    }
    url.searchParams.set('page', '1');
    router.push(url.toString());
  };

  return (
    <div className="space-y-6">
      <SubmissionListHeader locale={locale} currentPage={currentPage} totalPages={totalPages} />
      <SubmissionFiltersCard filters={filters} onApply={applyFilters} />
      {canRecalculate || canOfficial || canComment ? (
        <BulkActionBar selectedCount={selection.selectedCount} countNoun={dict.states.selection.noun} clearLabel={dict.states.selection.clear} onClear={selection.clear}>
          <SubmissionBulkActions
            submissionIds={[...selection.selectedIds]}
            submissions={submissions}
            canRecalculate={canRecalculate}
            canOfficial={canOfficial}
            canComment={canComment}
            onSucceeded={() => router.refresh()}
          />
        </BulkActionBar>
      ) : null}
      <BatchRecalcBar
        scope={{ contestId: filters.contestId, taskId: filters.taskId, userId: filters.userId }}
        canRecompute={canRecalculate}
        canComment={canComment}
      />
      <RecordList
        caption={dict.tables.submissionsList}
        rows={submissions}
        columns={columns}
        getRowKey={(submission) => submission.id}
        getRecordHref={(submission) => recordHref(locale, submission)}
        emptyState={
          <EmptyState icon={FileCode} title="No submissions found" />
        }
        sort={initialSort}
        onSortChange={applySort}
      />
      <RecordListPager currentPage={currentPage} totalPages={totalPages} onPageChange={handlePageChange} />
      <ReasonDialog request={reasonPrompt.request} onClose={reasonPrompt.close} onSubmit={reasonPrompt.submit} />
      <SubmissionRequeueToasts submissions={submissions} />
    </div>
  );
}
