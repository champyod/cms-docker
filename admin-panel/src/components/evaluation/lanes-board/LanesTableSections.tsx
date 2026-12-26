'use client';

import { EmptyState } from '@/components/core/EmptyState';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/core/Table';
import type { LaneRule, LanesBoardData, QueuedSubmission } from '@/lib/api/contracts';
import { interpolate } from '@/lib/interpolate';
import { laneName, ruleSelectors } from './lanes-model';
import type { LanesCopy } from './lanes-types';

interface RulesTableProps {
  readonly board: LanesBoardData;
  readonly copy: LanesCopy;
  readonly canEdit: boolean;
  readonly busy: boolean;
  readonly onRemoveRule: (rule: LaneRule, label: string) => void;
}

export function RulesTable({ board, copy, canEdit, busy, onRemoveRule }: RulesTableProps): React.JSX.Element {
  if (board.laneRules.length === 0) return <EmptyState title={copy.table.none} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.table.lane}</TableHead>
          <TableHead>{copy.table.scope}</TableHead>
          <TableHead>{copy.table.selectors}</TableHead>
          <TableHead>{copy.table.priority}</TableHead>
          <TableHead> </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {board.laneRules.map((rule) => (
          <TableRow key={rule.id}>
            <TableCell>{laneName(board, rule.lane_id) ?? `#${rule.lane_id}`}</TableCell>
            <TableCell>{copy.ruleScopes[rule.scope]}</TableCell>
            <TableCell>{ruleSelectors(rule)}</TableCell>
            <TableCell>{String(rule.priority)}</TableCell>
            <TableCell>
              {canEdit && (
                <button
                  type="button"
                  className="text-sm text-primary underline"
                  disabled={busy}
                  onClick={(): void => onRemoveRule(
                    rule,
                    interpolate(copy.ruleRemoved, {
                      lane: laneName(board, rule.lane_id) ?? `#${rule.lane_id}`,
                    }),
                  )}
                >
                  {copy.table.remove}
                </button>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

interface QueueTableProps {
  readonly board: LanesBoardData;
  readonly copy: LanesCopy;
  readonly canEdit: boolean;
  readonly busy: boolean;
  readonly onUnassignSubmission: (item: QueuedSubmission, label: string) => void;
}

export function QueueTable({ board, copy, canEdit, busy, onUnassignSubmission }: QueueTableProps): React.JSX.Element {
  if (board.queue.length === 0) return <EmptyState title={copy.emptyIncoming} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.table.submission}</TableHead>
          <TableHead>{copy.table.task}</TableHead>
          <TableHead>{copy.table.user}</TableHead>
          <TableHead>{copy.table.laneValue}</TableHead>
          <TableHead> </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {board.queue.map((item) => (
          <TableRow key={item.submissionId}>
            <TableCell>{`#${item.submissionId}`}</TableCell>
            <TableCell>{item.taskName}</TableCell>
            <TableCell>{item.username}</TableCell>
            <TableCell>{laneName(board, item.laneId) ?? copy.table.incoming}</TableCell>
            <TableCell>
              {canEdit && item.laneId !== null && (
                <button
                  type="button"
                  className="text-sm text-primary underline"
                  disabled={busy}
                  onClick={(): void => onUnassignSubmission(
                    item,
                    interpolate(copy.submissionUnassigned, { id: item.submissionId }),
                  )}
                >
                  {copy.table.unassign}
                </button>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
