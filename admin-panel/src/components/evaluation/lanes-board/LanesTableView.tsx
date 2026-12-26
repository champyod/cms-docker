'use client';

import { useState } from 'react';

import { Card } from '@/components/core/Card';
import { EmptyState } from '@/components/core/EmptyState';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';
import { Tabs } from '@/components/core/Tabs';
import type {
  LaneRecord,
  LaneRule,
  LaneUpdateRequest,
  LanesBoardData,
  QueuedSubmission,
  WorkerNodeView,
} from '@/lib/api/contracts';
import { interpolate } from '@/lib/interpolate';
import {
  laneQueue,
  laneRulesFor,
  laneWorkersFor,
  wouldCreateSpilloverCycle,
} from './lanes-model';
import { QueueTable, RulesTable } from './LanesTableSections';
import type { LanesCopy } from './lanes-types';

type SectionId = 'lanes' | 'rules' | 'queue';

interface LanesTableViewProps {
  readonly board: LanesBoardData;
  readonly copy: LanesCopy;
  readonly liveByServiceId: Record<number, WorkerNodeView>;
  readonly canEdit: boolean;
  readonly busy: boolean;
  readonly onRemoveWorker: (laneId: number, workerServiceId: number, label: string) => void;
  readonly onRemoveRule: (rule: LaneRule, label: string) => void;
  readonly onUnassignSubmission: (item: QueuedSubmission, label: string) => void;
  readonly onUpdateLane: (laneId: number, update: LaneUpdateRequest, label: string) => void;
}

const SELECT_CLASS =
  'h-9 rounded-md border border-input bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:opacity-60';

export function LanesTableView({
  board,
  copy,
  canEdit,
  busy,
  onRemoveWorker,
  onRemoveRule,
  onUnassignSubmission,
  onUpdateLane,
}: LanesTableViewProps): React.JSX.Element {
  const [section, setSection] = useState<SectionId>('lanes');
  const [tableError, setTableError] = useState<string | null>(null);

  const changeSpillover = (lane: LaneRecord, raw: string): void => {
    const next = raw === '' ? null : Number(raw);
    if (wouldCreateSpilloverCycle(board.lanes, lane.id, next)) {
      setTableError(copy.actionFailed);
      return;
    }
    setTableError(null);
    onUpdateLane(lane.id, { spillover_lane_id: next }, interpolate(copy.laneUpdated, { lane: lane.name }));
  };

  const changeCap = (lane: LaneRecord, raw: string): void => {
    const trimmed = raw.trim();
    const next = trimmed === '' ? null : Number.parseInt(trimmed, 10);
    if (next !== null && (!Number.isInteger(next) || next < 1)) return;
    if (next === lane.max_concurrency) return;
    onUpdateLane(lane.id, { max_concurrency: next }, interpolate(copy.laneUpdated, { lane: lane.name }));
  };

  return (
    <Card className="flex flex-col gap-3">
      <Tabs
        items={[
          { id: 'lanes', label: copy.table.lanes },
          { id: 'rules', label: copy.table.rules },
          { id: 'queue', label: copy.table.queue },
        ]}
        activeId={section}
        ariaLabel={copy.viewLabel}
        onSelect={(id): void => setSection(id as SectionId)}
      />
      {tableError !== null && <p role="alert" className="text-sm text-destructive">{tableError}</p>}

      {section === 'lanes' && (
        board.lanes.length === 0
          ? <EmptyState title={copy.table.none} />
          : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{copy.table.name}</TableHead>
                  <TableHead>{copy.table.spillover}</TableHead>
                  <TableHead>{copy.table.maxConcurrency}</TableHead>
                  <TableHead>{copy.table.workerList}</TableHead>
                  <TableHead>{copy.table.ruleList}</TableHead>
                  <TableHead>{copy.table.queueCount}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {board.lanes.map((lane) => {
                  const workers = laneWorkersFor(board, lane.id);
                  const rules = laneRulesFor(board, lane.id);
                  const queue = laneQueue(board, lane.id);
                  return (
                    <TableRow key={lane.id}>
                      <TableCell className="font-medium">{lane.name}</TableCell>
                      <TableCell>
                        <select
                          className={SELECT_CLASS}
                          aria-label={`${copy.table.spillover} ${lane.name}`}
                          value={lane.spillover_lane_id === null ? '' : String(lane.spillover_lane_id)}
                          disabled={!canEdit || busy}
                          onChange={(event): void => changeSpillover(lane, event.currentTarget.value)}
                        >
                          <option value="">{copy.table.none}</option>
                          {board.lanes.filter((other) => other.id !== lane.id).map((other) => (
                            <option key={other.id} value={other.id}>{other.name}</option>
                          ))}
                        </select>
                      </TableCell>
                      <TableCell>
                        <input
                          key={`${lane.id}:${String(lane.max_concurrency)}`}
                          className={`${SELECT_CLASS} w-20`}
                          type="number"
                          min={1}
                          aria-label={`${copy.table.maxConcurrency} ${lane.name}`}
                          defaultValue={lane.max_concurrency === null ? '' : String(lane.max_concurrency)}
                          disabled={!canEdit || busy}
                          onBlur={(event): void => changeCap(lane, event.currentTarget.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {workers.map((worker) => (
                            <span key={worker.id} className="lanes-table-chip">
                              {worker.name}
                              {canEdit && (
                                <button
                                  type="button"
                                  className="lanes-remove"
                                  aria-label={`${copy.table.remove} ${worker.name}`}
                                  disabled={busy}
                                  onClick={(): void => onRemoveWorker(
                                    lane.id,
                                    worker.id,
                                    interpolate(copy.workerRemoved, { worker: worker.name, lane: lane.name }),
                                  )}
                                >
                                  x
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {rules.map((rule) => (
                            <span key={rule.id} className="lanes-rule">
                              {copy.ruleScopes[rule.scope]}
                            </span>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>{String(queue.length)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )
      )}

      {section === 'rules' && (
        <RulesTable board={board} copy={copy} canEdit={canEdit} busy={busy} onRemoveRule={onRemoveRule} />
      )}
      {section === 'queue' && (
        <QueueTable
          board={board}
          copy={copy}
          canEdit={canEdit}
          busy={busy}
          onUnassignSubmission={onUnassignSubmission}
        />
      )}
    </Card>
  );
}
