'use client';

import { useMemo, useState, useTransition } from 'react';
import { usePathname } from 'next/navigation';

import { createPatchingWaiver, endPatchingWaiver } from '@/app/actions/securityPatching';
import { CountsTable, type CountRow } from '@/components/core/CountsTable';
import { PageBand } from '@/components/core/PageBand';
import type { SecurityCountTrends } from '@/lib/security/patching-read-trends';
import { StateChip, type StateTone } from '@/components/core/StateChip';
import { Button } from '@/components/core/Button';
import { CardBlock } from '@/components/core/CardBlock';
import { Card } from '@/components/core/Card';
import { Dialog } from '@/components/core/Dialog';
import { EmptyState } from '@/components/core/EmptyState';
import { Input } from '@/components/core/Input';
import { SelectField } from '@/components/core/FormField';
import { useDictionary } from '@/hooks/useDictionary';
import { ResponsiveTable, type ResponsiveColumn } from '@/components/core/ResponsiveTable';
import { RecordListPager } from '@/components/list/RecordListPager';
import { BulkWaiveDialog } from '@/components/security/BulkWaiveDialog';
import { PatchingFlipBanner } from '@/components/security/PatchingFlipBanner';
import { useAppRouter } from '@/hooks/useAppRouter';
import type { Dictionary } from '@/lib/dictionary';
import { REACHABILITY_VALUES, type Reachability } from '@/lib/security/kernel-reachability';
import {
  defaultDirection,
  isPatchingSource,
  PATCHING_SEVERITIES,
  PATCHING_SORTS,
  PATCHING_SOURCES,
  patchingSearchParams,
  type PatchingFinding,
  type PatchingGroup,
  type PatchingListState,
  type PatchingQuery,
  type PatchingReachabilityFilter,
  type PatchingSeverity,
  type PatchingSort,
  type PatchingWaiver,
  type WaiverState,
} from '@/lib/security/patching';

type PatchingCopy = Dictionary['security']['patching'];

interface PatchingPanelProps {
  /** One page of the feed plus the counts for all of it; the filters live in `state.page.query`. */
  readonly state: PatchingListState;
  readonly copy: PatchingCopy;
  /** Whether the reader holds patching:waive; the read key alone must not offer a write. */
  readonly canWaive: boolean;
  /** Per-day history for the four counts, when the page could read it. */
  readonly trends?: SecurityCountTrends;
}

/** Deterministic day label: the same string on the server render and the client hydration. */
function day(iso: string): string {
  return iso.slice(0, 10);
}

function fill(template: string, date: string): string {
  return template.replace('{date}', day(date));
}

function counted(template: string, count: number): string {
  return template.replace('{count}', String(count));
}

/** Fills `{name}` placeholders; the pager line needs three of them. */
function filled(template: string, values: Record<string, number>): string {
  return Object.entries(values).reduce(
    (line, [key, value]) => line.replace(`{${String(key)}}`, String(value)),
    template,
  );
}

const SEVERITY_TONE: Record<string, StateTone> = {
  CRITICAL: 'destructive',
  HIGH: 'warning',
  MEDIUM: 'info',
  LOW: 'neutral',
  UNKNOWN: 'neutral',
};

// WHY unknown is amber and never neutral: an unanswered question must not read as a safe one.
const REACHABILITY_TONE: Record<Reachability, StateTone> = {
  reachable: 'destructive',
  unreachable: 'neutral',
  unknown: 'warning',
};

// The badge a row shows: the stored verdict, exactly the value the reachability filter selects on.
function ReachabilityCell({
  finding,
  copy,
}: {
  finding: PatchingFinding;
  copy: PatchingCopy;
}): React.JSX.Element {
  return (
    <StateChip tone={REACHABILITY_TONE[finding.reachability]} label={copy.reachability[finding.reachability]} />
  );
}

/**
 * A waiver row's review state, in the same vocabulary a finding's waiver column renders.
 *
 * WHY derived here and not stored: `expired` is the read path's verdict at request time, and the
 * cell must say exactly what the overview card counted — one value, two renderings.
 */
function waiverCellState(waiver: PatchingWaiver): WaiverState {
  return waiver.expired
    ? { status: 'expired', reviewBy: waiver.reviewBy }
    : { status: 'active', reviewBy: waiver.reviewBy };
}

function WaiverCell({ waiver, copy }: { waiver: WaiverState; copy: PatchingCopy }): React.JSX.Element {
  if (waiver.status === 'none') {
    return <span className="text-xs text-muted-foreground">{copy.waiver.none}</span>;
  }
  if (waiver.status === 'active') {
    return <StateChip tone="success" label={fill(copy.waiver.active, waiver.reviewBy)} />;
  }
  // Why red and the word "expired": a lapsed decision is not a quiet state. It stays on the
  // row and in its own section below, because hiding it is what an ignore line used to do.
  return <StateChip tone="destructive" label={fill(copy.waiver.expired, waiver.reviewBy)} />;
}

export function PatchingPanel({ state, copy, canWaive, trends }: PatchingPanelProps): React.JSX.Element {
  const dict = useDictionary();
  const [waiveTarget, setWaiveTarget] = useState<{ source: string; match: string } | null>(null);
  const [endTarget, setEndTarget] = useState<PatchingWaiver | null>(null);
  const [match, setMatch] = useState('');
  const [reason, setReason] = useState('');
  const [reviewBy, setReviewBy] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useAppRouter();
  const pathname = usePathname();

  const query = state.page.query;
  const expired = useMemo(() => state.waivers.filter((waiver) => waiver.expired), [state.waivers]);
  // The whole filtered set, from the SQL count — not the rows on this page. The empty state and the
  // pager both have to describe the set, or "page 1 of 1" would mean "the feed is clean" the moment
  // a filter matched nothing.
  const total = state.page.total;
  const filtered =
    query.source !== 'all' || query.severity !== 'all' || query.reachability !== 'all' || query.flip !== 'all';

  /**
   * The URL for a view of this table.
   *
   * WHY the page number lives in the URL and not in state: the rows are sliced by the database, so a
   * page is something the server resolves. A link is therefore the honest control — it survives a
   * reload, can be shared, and needs no client cache to stay in step with the SQL.
   */
  function hrefFor(next: Partial<PatchingQuery>): string {
    const params = new URLSearchParams(patchingSearchParams({ ...query, ...next }));
    const search = params.toString();
    return search === '' ? pathname : `${pathname}?${search}`;
  }

  /**
   * A filter change always returns to the first page.
   *
   * WHY: page 7 of the old filter is not page 7 of the new one — keeping the number would land the
   * reader on a page that may not exist for the rows they just asked for.
   */
  function applyFilter(next: Partial<PatchingQuery>): void {
    router.push(hrefFor({ ...next, page: 1 }));
  }

  function openWaive(target: { source: string; match: string }): void {
    setWaiveTarget(target);
    setMatch(target.match);
    setReason('');
    setReviewBy('');
    setFeedback(null);
  }

  function submitWaive(): void {
    if (waiveTarget === null) return;
    startTransition(async () => {
      const result = await createPatchingWaiver({
        source: waiveTarget.source,
        match,
        reason,
        reviewBy,
      });
      if (result.success) {
        setWaiveTarget(null);
        setFeedback(copy.saved);
        return;
      }
      setFeedback(result.error ?? copy.failed);
    });
  }

  function submitEnd(): void {
    if (endTarget === null) return;
    startTransition(async () => {
      const result = await endPatchingWaiver(endTarget.id, reason);
      if (result.success) {
        setEndTarget(null);
        setFeedback(copy.ended);
        return;
      }
      setFeedback(result.error ?? copy.failed);
    });
  }

  const findingColumns: ResponsiveColumn<PatchingFinding>[] = [
    {
      key: 'severity',
      header: copy.columns.severity,
      mobileLabel: copy.columns.severity,
      render: (finding) =>
        finding.severity === null ? (
          <span className="text-xs text-muted-foreground">, </span>
        ) : (
          <StateChip tone={SEVERITY_TONE[finding.severity] ?? 'neutral'} label={finding.severity} />
        ),
    },
    {
      key: 'reachability',
      header: copy.columns.reachability,
      mobileLabel: copy.columns.reachability,
      render: (finding) => <ReachabilityCell finding={finding} copy={copy} />,
    },
    {
      key: 'subject',
      header: copy.columns.subject,
      mobileLabel: copy.columns.subject,
      render: (finding) => (
        <div className="min-w-0">
          <p className="truncate font-mono text-sm">{finding.subject}</p>
          {finding.title !== null && (
            <p className="truncate text-xs text-muted-foreground">{finding.title}</p>
          )}
        </div>
      ),
    },
    {
      key: 'version',
      header: `${copy.columns.installed} → ${copy.columns.available}`,
      mobileLabel: `${copy.columns.installed} → ${copy.columns.available}`,
      render: (finding) => (
        <span className="font-mono text-xs">
          {finding.installed ?? ', '} → {finding.available ?? ', '}
        </span>
      ),
    },
    {
      key: 'host',
      header: copy.columns.host,
      mobileLabel: copy.columns.host,
      render: (finding) => <span className="font-mono text-xs">{finding.host ?? ', '}</span>,
    },
    {
      key: 'firstSeen',
      header: copy.columns.firstSeen,
      mobileLabel: copy.columns.firstSeen,
      render: (finding) => <span className="font-mono text-xs">{day(finding.firstSeen)}</span>,
    },
    {
      key: 'lastSeen',
      header: copy.columns.lastSeen,
      mobileLabel: copy.columns.lastSeen,
      render: (finding) => <span className="font-mono text-xs">{day(finding.lastSeen)}</span>,
    },
    {
      key: 'waiver',
      header: copy.columns.waiver,
      mobileLabel: copy.columns.waiver,
      render: (finding) => <WaiverCell waiver={finding.waiver} copy={copy} />,
    },
  ];

  /**
   * The waiver list, as the same shared table the findings use.
   *
   * WHY the table component and not a bespoke list: a waiver is a row with columns (what it
   * covers, why, who signed it, when it lapses) exactly like a finding is, and the page already
   * has one responsive table that renders a row as a card on a phone. A second hand-built markup
   * for the same shape would drift from it the first time either changed.
   *
   * WHY the review date is a badge and not a column of plain dates: a lapsed decision has to read
   * as a failure at a glance, and the same red the findings use for a finding whose waiver expired
   * is what tells the operator "this is the one CI is complaining about".
   */
  const waiverColumns: ResponsiveColumn<PatchingWaiver>[] = [
    {
      key: 'source',
      header: copy.columns.source,
      mobileLabel: copy.columns.source,
      render: (waiver) => (
        <span className="font-mono text-xs">
          {isPatchingSource(waiver.source) ? copy.sources[waiver.source] : waiver.source}
        </span>
      ),
    },
    {
      key: 'match',
      header: copy.columns.match,
      mobileLabel: copy.columns.match,
      render: (waiver) => <span className="font-mono text-sm">{waiver.match}</span>,
    },
    {
      key: 'reason',
      header: copy.columns.reason,
      mobileLabel: copy.columns.reason,
      render: (waiver) => (
        <p className="max-w-prose text-xs text-muted-foreground">{waiver.reason}</p>
      ),
    },
    {
      key: 'owner',
      header: copy.columns.owner,
      mobileLabel: copy.columns.owner,
      render: (waiver) => (
        <span className="text-xs">
          {waiver.createdByName ?? `#${String(waiver.createdBy)}`}
        </span>
      ),
    },
    {
      key: 'reviewBy',
      header: copy.columns.reviewBy,
      mobileLabel: copy.columns.reviewBy,
      render: (waiver) => <WaiverCell waiver={waiverCellState(waiver)} copy={copy} />,
    },
  ];

  // Topic 15: a card holds one named block. The findings are one block; the source groups are
  // sections inside it, not four cards on one surface.
  function renderGroup(group: PatchingGroup): React.JSX.Element {
    return (
      <section key={group.source} className="min-w-0">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
          <h3 className="text-base font-medium">{copy.sources[group.source]}</h3>
          <span className="font-mono text-sm text-muted-foreground">{group.findings.length}</span>
        </div>
        <ResponsiveTable
          caption={dict.tables.patchingFindings}
          columns={findingColumns}
          rows={[...group.findings]}
          getRowKey={(finding) => finding.id}
          emptyState={<EmptyState title={copy.allClear} />}
          renderRowActions={
            canWaive
              ? (finding) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openWaive({ source: finding.source, match: finding.key })}
                  >
                    {copy.waive}
                  </Button>
                )
              : undefined
          }
        />
      </section>
    );
  }

  // The four counts this page reads, in the shape topic 16a decided: a value, the stored series
  // where one exists, and a link into the rows that produced the number.
  const countRows: CountRow[] = [
    { id: 'staleImages', label: copy.cards.staleImages, value: state.cards.staleImages, series: trends?.openBySource.diun, detail: { label: copy.cards.staleImages, href: hrefFor({ source: 'diun', page: 1 }) } },
    { id: 'unresolvedCves', label: copy.cards.unresolvedCves, value: state.cards.unresolvedCves, series: trends?.openBySource.osv, detail: { label: copy.cards.unresolvedCves, href: hrefFor({ source: 'osv', page: 1 }) } },
    { id: 'expiredWaivers', label: copy.cards.expiredWaivers, value: state.cards.expiredWaivers, series: trends?.expiredWaivers, detail: { label: copy.cards.expiredWaivers, href: hrefFor({ flip: 'waived', page: 1 }) } },
    { id: 'hostOsUpdates', label: copy.cards.hostOsUpdates, value: state.cards.hostOsUpdates, series: trends?.hostOsUpdates, detail: { label: copy.cards.hostOsUpdates, href: hrefFor({ source: 'rootfs', page: 1 }) } },
  ];

  return (
    <div className="space-y-5">
      <PageBand
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-sm text-muted-foreground">{counted(copy.filters.match, total)}</p>
            {canWaive && (
              <Button variant="secondary" onClick={() => setBulkOpen(true)}>
                {copy.bulkWaive.button}
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            id="patching-source"
            label={copy.filters.source}
            value={query.source}
            className="sm:w-56"
            onChange={(event) => applyFilter({ source: event.target.value as PatchingQuery['source'] })}
          >
            <option value="all">{copy.filters.allSources}</option>
            {PATCHING_SOURCES.map((source) => (
              <option key={source} value={source}>
                {copy.sources[source]}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="patching-severity"
            label={copy.filters.severity}
            value={query.severity}
            className="sm:w-48"
            onChange={(event) =>
              applyFilter({ severity: event.target.value as PatchingQuery['severity'] })
            }
          >
            <option value="all">{copy.filters.allSeverities}</option>
            {PATCHING_SEVERITIES.map((severity: PatchingSeverity) => (
              <option key={severity} value={severity}>
                {severity}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="patching-reachability"
            label={copy.filters.reachability}
            value={query.reachability}
            className="sm:w-48"
            onChange={(event) =>
              applyFilter({
                reachability: event.target.value as PatchingReachabilityFilter,
              })
            }
          >
            <option value="all">{copy.filters.allReachability}</option>
            {REACHABILITY_VALUES.map((value: Reachability) => (
              <option key={value} value={value}>
                {copy.reachability[value]}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="patching-flip"
            label={copy.filters.flip}
            value={query.flip}
            className="sm:w-56"
            onChange={(event) =>
              applyFilter({ flip: event.target.value === 'waived' ? 'waived' : 'all' })
            }
          >
            <option value="all">{copy.filters.flipAll}</option>
            <option value="waived">{copy.filters.flipWaived}</option>
          </SelectField>
          <SelectField
            id="patching-sort"
            label={copy.filters.sort}
            value={query.sort}
            className="sm:w-48"
            onChange={(event) => {
              // A new sort field brings its own default direction; keeping the previous field's is
              // how "sort by subject" rendered Z→A because the date column sorted descending.
              const sort = event.target.value as PatchingSort;
              applyFilter({ sort, direction: defaultDirection(sort) });
            }}
          >
            {PATCHING_SORTS.map((sort: PatchingSort) => (
              <option key={sort} value={sort}>
                {copy.filters.sorts[sort]}
              </option>
            ))}
          </SelectField>
          <SelectField
            id="patching-direction"
            label={copy.filters.direction}
            value={query.direction}
            className="sm:w-40"
            onChange={(event) =>
              applyFilter({ direction: event.target.value === 'asc' ? 'asc' : 'desc' })
            }
          >
            <option value="desc">{copy.filters.descending}</option>
            <option value="asc">{copy.filters.ascending}</option>
          </SelectField>
        </div>
      </PageBand>

      {/* Why above the cards: the count is the one number on this page that names a decision that
          no longer fits its host, and it must lead to the rows rather than sit among inventories. */}
      <PatchingFlipBanner
        count={state.waivedReachable}
        href={hrefFor({ flip: 'waived', page: 1 })}
        copy={copy}
      />

      {/* Topic 16a: the counts are one urgency-sorted table, not four tiles with a big number over a
          small label. The two that store history carry a real series; the other two say so. */}
      <CountsTable title={copy.countsTitle} counts={countRows} />

      {feedback !== null && <p className="text-sm text-muted-foreground">{feedback}</p>}

      {total === 0 ? (
        <Card>
          {/* Why the two sentences: "nothing is wrong" and "nothing matches your filter" are
              different facts, and showing the first one under a filter would be a lie. */}
          <EmptyState title={filtered ? copy.filters.noMatch : copy.allClear} />
        </Card>
      ) : (
        <>
          <CardBlock title={copy.findingsTitle}>
            <div className="space-y-6">{state.groups.map(renderGroup)}</div>
          </CardBlock>
          <div className="space-y-2">
            <p className="text-center text-sm text-muted-foreground">
              {filled(copy.pager.range, {
                from: Math.min(total, (state.page.query.page - 1) * state.page.pageSize) + 1,
                to: Math.min(total, state.page.query.page * state.page.pageSize),
                total,
              })}
            </p>
            <RecordListPager
              currentPage={state.page.query.page}
              totalPages={state.page.pageCount}
              totalRows={total}
              rowLabel={copy.pager.row}
              hrefForPage={(page) => hrefFor({ page })}
            />
          </div>
        </>
      )}

      <CardBlock title={copy.waiversTitle} aside={<span className="font-mono text-sm text-muted-foreground">{state.waivers.length}</span>}>
        {expired.length > 0 && (
          <p className="mb-3 text-sm text-destructive">{counted(copy.expiredNotice, expired.length)}</p>
        )}
        <ResponsiveTable
          caption={dict.tables.patchingWaivers}
          columns={waiverColumns}
          rows={[...state.waivers]}
          getRowKey={(waiver) => waiver.id}
          // Why no empty-state card inside an empty card: the title and the sentence are one
          // statement ("nothing is waived"), and the shared empty state already reads as one.
          emptyState={<EmptyState title={copy.waiversEmpty} />}
          renderRowActions={
            canWaive
              ? (waiver) => (
                  <Button
                    variant="negativeOutline"
                    size="sm"
                    onClick={() => {
                      setEndTarget(waiver);
                      setReason('');
                      setFeedback(null);
                    }}
                  >
                    {copy.endWaiver}
                  </Button>
                )
              : undefined
          }
        />
      </CardBlock>

      <Dialog
        open={waiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setWaiveTarget(null);
        }}
        title={copy.createTitle}
        description={copy.createDescription}
        pending={pending}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setWaiveTarget(null)} disabled={pending}>
              {copy.cancel}
            </Button>
            <Button
              loading={pending}
              disabled={match.trim() === '' || reason.trim() === '' || reviewBy.trim() === ''}
              onClick={submitWaive}
            >
              {copy.submit}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Input label={copy.matchLabel} value={match} onChange={(event) => setMatch(event.target.value)} required />
          <Input label={copy.reasonLabel} value={reason} onChange={(event) => setReason(event.target.value)} required />
          <Input
            label={copy.reviewByLabel}
            type="date"
            value={reviewBy}
            onChange={(event) => setReviewBy(event.target.value)}
            required
          />
        </div>
      </Dialog>

      <Dialog
        open={endTarget !== null}
        onOpenChange={(open) => {
          if (!open) setEndTarget(null);
        }}
        title={copy.endTitle}
        description={copy.endDescription}
        pending={pending}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEndTarget(null)} disabled={pending}>
              {copy.cancel}
            </Button>
            <Button
              variant="negative"
              loading={pending}
              disabled={reason.trim() === ''}
              onClick={submitEnd}
            >
              {copy.endWaiver}
            </Button>
          </div>
        }
      >
        <Input label={copy.reasonLabel} value={reason} onChange={(event) => setReason(event.target.value)} required />
      </Dialog>

      <BulkWaiveDialog
        open={bulkOpen}
        copy={copy}
        onClose={() => setBulkOpen(false)}
        onRecorded={setFeedback}
      />
    </div>
  );
}
